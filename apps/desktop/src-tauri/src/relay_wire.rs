//! Bounded TLS/JSON-lines protocol. No capture, input or media consumer exists here.
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::{
    future::Future,
    time::{Duration, Instant},
};
use tokio::{
    io::AsyncWriteExt,
    net::TcpStream,
    sync::{mpsc, watch},
};
use tokio_util::codec::{FramedRead, LinesCodec};
use zeroize::Zeroizing;

#[derive(Clone, Serialize, Deserialize)]
pub struct Signal {
    pub kind: String,
    pub payload: String,
}
const MAX_SIGNAL_PAYLOAD: usize = 8 * 1024;
const MAX_CIPHER_PAYLOAD: usize = crate::encrypted_session::MAX_ENVELOPE;
const MAX_WIRE_LINE: usize = 40 * 1024;
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
enum Incoming {
    Ready,
    Signal {
        kind: String,
        payload: String,
    },
    #[serde(rename = "handshake-challenge", rename_all = "camelCase")]
    Challenge {
        request_id: String,
        operator_id: String,
        device_id: String,
        operator_public_key: String,
        agent_public_key: String,
        nonce: String,
    },
    #[serde(rename = "handshake-verified")]
    HandshakeVerified,
}
#[derive(Clone)]
pub enum WireEvent {
    Ready,
    Received(String),
    MutualVerified,
    CipherReady,
    CipherLive,
    Data(crate::encrypted_session::Received),
}
pub fn valid_signal(role: &str, signal: &Signal, outgoing: bool) -> bool {
    if !matches!(role, "agent" | "operator") {
        return false;
    }
    let sender = if outgoing {
        role
    } else if role == "agent" {
        "operator"
    } else {
        "agent"
    };
    let cipher = signal.kind == "ice"
        && serde_json::from_str::<serde_json::Value>(&signal.payload)
            .is_ok_and(|value| value["type"] == crate::encrypted_session::CIPHER_KIND);
    signal.payload.len()
        <= if cipher {
            MAX_CIPHER_PAYLOAD
        } else {
            MAX_SIGNAL_PAYLOAD
        }
        && (signal.kind == "ice"
            || (sender == "operator" && signal.kind == "offer")
            || (sender == "agent" && signal.kind == "answer"))
}

#[cfg(test)]
#[path = "relay_wire_tests.rs"]
mod tests;
pub fn connector() -> Result<native_tls::TlsConnector, String> {
    native_tls::TlsConnector::builder()
        .min_protocol_version(Some(native_tls::Protocol::Tlsv12))
        .build()
        .map_err(|_| "Validador de certificado TLS indisponível.".into())
}
pub struct WireConfig {
    pub host: String,
    pub port: u16,
    pub role: String,
    pub request_id: String,
    pub scope: String,
    pub token: Zeroizing<String>,
    pub expires: Instant,
    pub handshake: Option<crate::mutual_handshake::Handshake>,
}
pub async fn run<G, F, E>(
    config: WireConfig,
    tls: native_tls::TlsConnector,
    mut stopped: watch::Receiver<bool>,
    mut outgoing: mpsc::Receiver<Signal>,
    guard: G,
    event: E,
) -> Result<(), String>
where
    G: Fn() -> F,
    F: Future<Output = bool>,
    E: Fn(WireEvent),
{
    let mut handshake = config.handshake;
    let mut encrypted: Option<crate::encrypted_session::EncryptedSession> = None;
    if !matches!(config.role.as_str(), "agent" | "operator")
        || !matches!(config.scope.as_str(), "VIEW" | "CONTROL")
        || config.request_id.is_empty()
        || config.request_id.len() > 128
        || config.token.len() > 8192
        || config.port == 0
    {
        return Err("Vínculo de relay inválido.".into());
    }
    let socket = tokio::select! { biased;
        _ = stopped.changed() => return Ok(()),
        result = tokio::time::timeout(Duration::from_secs(5), async {
            let tcp = TcpStream::connect((config.host.as_str(), config.port)).await.map_err(|_| "Relay TCP indisponível.")?;
            tokio_native_tls::TlsConnector::from(tls).connect(&config.host, tcp).await.map_err(|_| "TLS recusado: confira certificado, nome e cadeia de confiança.")
        }) => result.map_err(|_| "Timeout de conexão TLS.")??,
    };
    let valid = tokio::select! { biased; _ = stopped.changed() => return Ok(()), result = tokio::time::timeout(Duration::from_secs(2), guard()) => result.unwrap_or(false) };
    if *stopped.borrow() {
        return Ok(());
    }
    if config.expires <= Instant::now() {
        return Err("Credencial ou pedido expirou antes do join.".into());
    }
    if !valid {
        return Err("Autorização local encerrada antes do join.".into());
    }
    let (read, mut write) = tokio::io::split(socket);
    let mut lines = FramedRead::new(read, LinesCodec::new_with_max_length(MAX_WIRE_LINE));
    let join = Zeroizing::new(serde_json::json!({ "type": "join", "role": config.role, "token": config.token.as_str(), "requestId": config.request_id, "scope": config.scope }).to_string() + "\n");
    if join.len() > 16385 {
        return Err("Join excedeu o limite do protocolo.".into());
    }
    tokio::select! { biased; _ = stopped.changed() => return Ok(()), result = tokio::time::timeout(Duration::from_secs(2), write.write_all(join.as_bytes())) => { result.map_err(|_| "Timeout no join.")?.map_err(|_| "Falha ao enviar join.")?; } }
    let mut ready = false;
    let start = Instant::now();
    let mut last_received = Instant::now();
    let mut rate_start = Instant::now();
    let mut count = 0u32;
    let mut in_count = 0u32;
    let mut monitor = tokio::time::interval(Duration::from_millis(200));
    let mut ping: Option<(String, Instant)> = None;
    let mut ping_at = Instant::now();
    loop {
        if *stopped.borrow() {
            return Ok(());
        }
        tokio::select! { biased;
            _ = stopped.changed() => return Ok(()),
            _ = monitor.tick() => {
                if *stopped.borrow() { return Ok(()); }
                if config.expires <= Instant::now() { return Err("Credencial ou pedido expirou; relay fechado.".into()); }
                if (!ready && start.elapsed() >= Duration::from_secs(15)) || last_received.elapsed() >= Duration::from_secs(30) || ((handshake.as_ref().is_some_and(|h|!h.verified())||encrypted.as_ref().is_some_and(|s|!s.confirmed())) && start.elapsed()>=Duration::from_secs(30)) { return Err("Timeout de sinalização/handshake; relay fechado.".into()); }
                let valid = tokio::select! { biased; _ = stopped.changed() => return Ok(()), result = tokio::time::timeout(Duration::from_secs(2), guard()) => result.unwrap_or(false) };
                if !valid { return Err("Consentimento, identidade ou autorização revogados; relay fechado.".into()); }
                if encrypted.as_ref().is_some_and(|s|s.confirmed()) {
                    if ping.as_ref().is_some_and(|(_,at)|at.elapsed()>Duration::from_millis(900)){return Err("Ponta remota não respondeu ao desafio vivo; IO encerrado.".into())}
                    if ping.is_none()&&ping_at.elapsed()>Duration::from_millis(300){
                        use rand_core::RngCore;use base64::Engine;
                        let mut nonce=[0;32];rand_core::OsRng.fill_bytes(&mut nonce);
                        let token=base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(nonce);
                        let payload=encrypted.as_mut().ok_or("Cifra ausente.")?.control("ping",&token)?;
                        write_cipher_control(&mut write,payload).await?;
                        ping=Some((token,Instant::now()));ping_at=Instant::now();
                    }
                }
            }
            line = lines.next() => {
                let line = line.ok_or("Relay fechou a conexão; nenhuma mídia foi iniciada.")?.map_err(|_| "Linha TLS inválida ou maior que 16 KiB.")?;
                last_received = Instant::now();
                if rate_start.elapsed() >= Duration::from_secs(1) { rate_start = Instant::now(); count = 0; in_count = 0; }
                in_count += 1; if in_count > 120 { return Err("Limite de mensagens recebidas excedido.".into()); }
                match serde_json::from_str::<Incoming>(&line).map_err(|_| "Mensagem de sinalização incompatível.")? {
                    Incoming::Ready if !ready => {
                        ready = true; event(WireEvent::Ready);
                        if let Some(h) = handshake.as_ref() {
                            tokio::time::timeout(Duration::from_secs(2),write.write_all((h.key_message()+"\n").as_bytes())).await.map_err(|_|"Timeout de chave.")?.map_err(|_|"Envio de chave falhou.")?;
                        }
                    },
                    Incoming::Challenge {request_id,operator_id,device_id,operator_public_key,agent_public_key,nonce} if ready => {
                        let h=handshake.as_mut().ok_or("Handshake não solicitado localmente.")?;
                        let messages=h.challenge(crate::mutual_handshake::Challenge {request_id,operator_id,device_id,operator_public_key,agent_public_key,nonce})?;
                        let valid=tokio::time::timeout(Duration::from_secs(2),guard()).await.unwrap_or(false);
                        if *stopped.borrow() || !valid || config.expires<=Instant::now() { return Err("Autorização encerrada antes da prova.".into()); }
                        for message in messages {
                            let line=message+"\n";
                            tokio::select! { biased; _=stopped.changed()=>return Ok(()), result=tokio::time::timeout(Duration::from_secs(2),write.write_all(line.as_bytes()))=>{result.map_err(|_|"Timeout de prova.")?.map_err(|_|"Envio de prova falhou.")?;} }
                        }
                    },
                    Incoming::HandshakeVerified if ready => {
                        let h=handshake.as_mut().ok_or("Confirmação não solicitada.")?;
                        h.relay_verified()?;
                        if h.verified() {
                            let valid=tokio::time::timeout(Duration::from_secs(2),guard()).await.unwrap_or(false);
                            if *stopped.borrow() || !valid || config.expires<=Instant::now() {return Err("Autorização encerrada antes da confirmação mútua.".into())}
                            event(WireEvent::MutualVerified);
                            activate_cipher(h,&config.scope,&mut encrypted,&mut write).await?;
                        }
                    },
                    Incoming::Signal { kind, payload } if ready => {
                        let signal = Signal { kind, payload };
                        if !valid_signal(&config.role, &signal, false) { return Err("Sinal incompatível com o papel remoto.".into()); }
                        if let Some(h)=handshake.as_mut() {
                            let reserved=signal.kind=="ice" && serde_json::from_str::<serde_json::Value>(&signal.payload).is_ok_and(|v|v["type"]=="remotedesk-peer-proof:v1");
                            if !h.verified() || reserved {
                                if signal.kind!="ice" { return Err("Sinal antes da autenticação independente.".into()); }
                                h.peer_proof(&signal.payload)?;
                                if h.verified() {
                                    let valid=tokio::time::timeout(Duration::from_secs(2),guard()).await.unwrap_or(false);
                                    if *stopped.borrow() || !valid || config.expires<=Instant::now() {return Err("Autorização encerrada antes da confirmação mútua.".into())}
                                    event(WireEvent::MutualVerified);
                                    activate_cipher(h,&config.scope,&mut encrypted,&mut write).await?;
                                }
                                continue;
                            }
                        }
                        if signal.kind=="ice" && serde_json::from_str::<serde_json::Value>(&signal.payload).is_ok_and(|v|v["type"]==crate::encrypted_session::CIPHER_KIND) {
                            let valid=tokio::time::timeout(Duration::from_secs(2),guard()).await.unwrap_or(false);
                            if *stopped.borrow()||!valid||config.expires<=Instant::now(){return Err("Autorização encerrada antes dos dados cifrados.".into())}
                            let received=encrypted.as_mut().ok_or("Dados cifrados antes do handshake.")?.receive(&signal.payload)?;
                            match received {
                                crate::encrypted_session::Received::Confirmed=>event(WireEvent::CipherReady),
                                crate::encrypted_session::Received::Ping(token)=>{
                                    let payload=encrypted.as_mut().ok_or("Cifra ausente.")?.control("pong",&token)?;
                                    write_cipher_control(&mut write,payload).await?;
                                },
                                crate::encrypted_session::Received::Pong(token)=>{
                                    if ping.as_ref().is_none_or(|(expected,at)|*expected!=token||at.elapsed()>Duration::from_millis(900)){return Err("Resposta viva não corresponde ao desafio atual.".into())}
                                    ping=None;event(WireEvent::CipherLive);
                                },
                                data=>event(WireEvent::Data(data))
                            }
                            continue;
                        }
                        event(WireEvent::Received(signal.kind));
                    }
                    _ => return Err("Estado inesperado no protocolo de relay.".into()),
                }
            }
            signal = outgoing.recv() => {
                let Some(signal) = signal else { return Ok(()); };
                let native_data=signal.kind==crate::encrypted_session::INTERNAL_DATA_KIND;
                if !ready || handshake.as_ref().is_some_and(|h|!h.verified()) || (!native_data&&!valid_signal(&config.role, &signal, true)) { return Err("Sinal não permitido neste papel/estado.".into()); }
                if rate_start.elapsed() >= Duration::from_secs(1) { rate_start = Instant::now(); count = 0; in_count = 0; }
                count += 1; if count > 120 { return Err("Limite de mensagens enviadas excedido.".into()); }
                let valid = tokio::select! { biased; _ = stopped.changed() => return Ok(()), result = tokio::time::timeout(Duration::from_secs(2), guard()) => result.unwrap_or(false) };
                if !valid || config.expires <= Instant::now() { return Err("Autorização encerrada antes do envio.".into()); }
                let (kind,payload)=if native_data {("ice".to_string(),encrypted.as_mut().ok_or("Canal cifrado ausente.")?.send(&signal.payload)?)}else{(signal.kind,signal.payload)};
                let text = serde_json::json!({ "type": "signal", "kind": kind, "payload": payload }).to_string() + "\n";
                if text.len() > MAX_WIRE_LINE { return Err("Linha TLS excedeu o limite.".into()); }
                tokio::select! { biased; _ = stopped.changed() => return Ok(()), result = tokio::time::timeout(Duration::from_secs(2), write.write_all(text.as_bytes())) => { result.map_err(|_| "Timeout de envio.")?.map_err(|_| "Conexão fechada no envio.")?; } }
            }
        }
    }
}
async fn write_cipher_control<W: tokio::io::AsyncWrite + Unpin>(
    write: &mut W,
    payload: String,
) -> Result<(), String> {
    let line =
        serde_json::json!({"type":"signal","kind":"ice","payload":payload}).to_string() + "\n";
    tokio::time::timeout(Duration::from_millis(500), write.write_all(line.as_bytes()))
        .await
        .map_err(|_| "Heartbeat não pôde ser enviado.")?
        .map_err(|_| "Canal vivo perdido.".to_string())
}

async fn activate_cipher<W: tokio::io::AsyncWrite + Unpin>(
    h: &mut crate::mutual_handshake::Handshake,
    scope: &str,
    slot: &mut Option<crate::encrypted_session::EncryptedSession>,
    write: &mut W,
) -> Result<(), String> {
    if slot.is_some() {
        return Err("Cifra já inicializada.".into());
    }
    let mut session = h.take_session(scope)?;
    let payload = session.confirmation()?;
    let line =
        serde_json::json!({"type":"signal","kind":"ice","payload":payload}).to_string() + "\n";
    tokio::time::timeout(Duration::from_secs(2), write.write_all(line.as_bytes()))
        .await
        .map_err(|_| "Timeout de confirmação cifrada.")?
        .map_err(|_| "Falha de confirmação cifrada.")?;
    *slot = Some(session);
    Ok(())
}
