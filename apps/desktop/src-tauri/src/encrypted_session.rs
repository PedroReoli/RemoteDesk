//! Authenticated codec bridge. No screen capture or input driver runs here.
use crate::{
    ipc::events::FramePayload,
    mutual_handshake::Challenge,
    session_cipher::{Cipher, Packet},
    session_frames::FrameAssembler,
    session_input::{InputDecoder, NativeInput},
};
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;
pub const INTERNAL_DATA_KIND: &str = "native-session-data-v1";
pub const CIPHER_KIND: &str = "remotedesk-cipher:v1";
pub const MAX_ENVELOPE: usize = 32 * 1024;
const MAX_MESSAGE_JSON: usize = 22 * 1024;
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Wrapped {
    #[serde(rename = "type")]
    kind: String,
    packet: Packet,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Content {
    #[serde(rename = "type")]
    kind: String,
    request_id: String,
    scope: String,
    nonce: String,
    message: serde_json::Value,
}
#[derive(Clone)]
pub enum Received {
    Confirmed,
    Partial,
    Frame(FramePayload),
    Input(NativeInput),
    Ping(String),
    Pong(String),
    MediaReady(u32),
    ControlPaused,
    ReleaseInput,
}
pub struct EncryptedSession {
    cipher: Cipher,
    request: String,
    scope: String,
    nonce: String,
    role: String,
    confirmed: bool,
    frames: FrameAssembler,
    inputs: InputDecoder,
    send_frames: FrameAssembler,
    send_inputs: InputDecoder,
}
impl EncryptedSession {
    pub fn new(cipher: Cipher, role: &str, scope: &str, c: &Challenge) -> Result<Self, String> {
        if !matches!(scope, "VIEW" | "CONTROL") || !matches!(role, "agent" | "operator") {
            return Err("Vínculo de dados inválido.".into());
        }
        Ok(Self {
            cipher,
            request: c.request_id.clone(),
            scope: scope.into(),
            nonce: c.nonce.clone(),
            role: role.into(),
            confirmed: false,
            frames: FrameAssembler::default(),
            inputs: InputDecoder::default(),
            send_frames: FrameAssembler::default(),
            send_inputs: InputDecoder::default(),
        })
    }
    fn seal(&mut self, message: serde_json::Value) -> Result<String, String> {
        let plain = Zeroizing::new(
            serde_json::to_vec(&Content {
                kind: "remotedesk-data:v1".into(),
                request_id: self.request.clone(),
                scope: self.scope.clone(),
                nonce: self.nonce.clone(),
                message,
            })
            .map_err(|_| "Payload inválido.")?,
        );
        if plain.len() > crate::session_cipher::MAX_PLAINTEXT {
            return Err("Dados excedem o limite antes da cifra; fragmente o JPEG.".into());
        }
        let packet = self.cipher.seal(&plain)?;
        let text = serde_json::to_string(&Wrapped {
            kind: CIPHER_KIND.into(),
            packet,
        })
        .map_err(|_| "Pacote inválido.")?;
        if text.len() > MAX_ENVELOPE {
            return Err("Envelope excede o relay.".into());
        }
        Ok(text)
    }
    pub fn confirmation(&mut self) -> Result<String, String> {
        self.seal(serde_json::json!({
            "type": "key-confirm",
            "version": env!("CARGO_PKG_VERSION")
        }))
    }
    pub fn confirmed(&self) -> bool {
        self.confirmed
    }
    pub fn control(&mut self, kind: &str, token: &str) -> Result<String, String> {
        if !self.confirmed || !matches!(kind, "ping" | "pong") {
            return Err("Controle cifrado inválido.".into());
        }
        self.seal(serde_json::json!({"type":kind,"token":token}))
    }
    pub fn send(&mut self, json: &str) -> Result<String, String> {
        if !self.confirmed || json.len() > MAX_MESSAGE_JSON {
            return Err("Chaves não confirmadas ou mensagem excessiva.".into());
        }
        let value: serde_json::Value =
            serde_json::from_str(json).map_err(|_| "Mensagem de dados inválida.")?;
        Self::validate(
            &self.role,
            &self.scope,
            &value,
            &mut self.send_frames,
            &mut self.send_inputs,
        )?;
        self.seal(value)
    }
    pub fn receive(&mut self, text: &str) -> Result<Received, String> {
        let result = self.receive_inner(text);
        if result.is_err() {
            self.cipher.close();
            self.frames.close();
            self.inputs.close()
        }
        result
    }
    fn receive_inner(&mut self, text: &str) -> Result<Received, String> {
        if text.len() > MAX_ENVELOPE {
            return Err("Envelope excessivo.".into());
        }
        let wrapped: Wrapped =
            serde_json::from_str(text).map_err(|_| "Envelope cifrado inválido.")?;
        if wrapped.kind != CIPHER_KIND {
            return Err("Domínio cifrado inválido.".into());
        }
        let plain = self.cipher.open(&wrapped.packet)?;
        if plain.len() > crate::session_cipher::MAX_PLAINTEXT {
            return Err("Plaintext excede o limite local.".into());
        }
        let content: Content =
            serde_json::from_slice(&plain).map_err(|_| "Conteúdo cifrado inválido.")?;
        if content.kind != "remotedesk-data:v1"
            || content.request_id != self.request
            || content.scope != self.scope
            || content.nonce != self.nonce
        {
            return Err("Pacote fora do pedido, ação ou nonce local.".into());
        }
        if !self.confirmed {
            let msg_type = content.message.get("type").and_then(|v| v.as_str());
            if msg_type != Some("key-confirm") {
                return Err("Confirmação de chaves ausente.".into());
            }
            let own_version = env!("CARGO_PKG_VERSION");
            let peer_version = content
                .message
                .get("version")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if peer_version != own_version {
                return Err(format!(
                    "Incompatibilidade de versão do Domus RemoteDesk: versão local {} vs versão remota {}. Ambas as pontas devem estar na mesma versão.",
                    own_version, peer_version
                ));
            }
            self.confirmed = true;
            return Ok(Received::Confirmed);
        }
        let remote = if self.role == "operator" {
            "agent"
        } else {
            "operator"
        };
        Self::validate(
            remote,
            &self.scope,
            &content.message,
            &mut self.frames,
            &mut self.inputs,
        )
    }
    fn validate(
        sender: &str,
        scope: &str,
        v: &serde_json::Value,
        frames: &mut FrameAssembler,
        inputs: &mut InputDecoder,
    ) -> Result<Received, String> {
        match v["type"].as_str() {
            Some(kind @ ("ping" | "pong")) => {
                use base64::Engine;
                let token = v["token"].as_str().ok_or("Heartbeat sem token.")?;
                let raw = base64::engine::general_purpose::URL_SAFE_NO_PAD
                    .decode(token)
                    .map_err(|_| "Heartbeat inválido.")?;
                if v.as_object().is_none_or(|o| o.len() != 2)
                    || raw.len() != 32
                    || base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(raw) != token
                {
                    return Err("Heartbeat não canônico.".into());
                }
                Ok(if kind == "ping" {
                    Received::Ping(token.into())
                } else {
                    Received::Pong(token.into())
                })
            }
            Some("media-ready") if sender == "agent" => {
                let id = v["displayId"]
                    .as_u64()
                    .filter(|n| *n <= 65535)
                    .ok_or("Monitor remoto inválido.")?;
                if v.as_object().is_none_or(|o| o.len() != 2) {
                    return Err("Metadados de mídia inválidos.".into());
                }
                Ok(Received::MediaReady(id as u32))
            }
            Some("release-input") if sender == "operator" && scope == "CONTROL" => {
                if v.as_object().is_none_or(|o| o.len() != 1) {
                    return Err("Limpeza de entrada inválida.".into());
                }
                Ok(Received::ReleaseInput)
            }
            Some("control-paused") if sender == "agent" && scope == "CONTROL" => {
                if v.as_object().is_none_or(|o| o.len() != 1) {
                    return Err("Estado de controle inválido.".into());
                }
                Ok(Received::ControlPaused)
            }
            Some("frame") if sender == "agent" => {
                let fragment =
                    serde_json::from_value(v.clone()).map_err(|_| "Fragmento inválido.")?;
                Ok(frames
                    .push(fragment, std::time::Instant::now())?
                    .map(Received::Frame)
                    .unwrap_or(Received::Partial))
            }
            Some("input") if sender == "operator" && scope == "CONTROL" => {
                Ok(Received::Input(inputs.parse(&v.to_string(), scope)?))
            }
            _ => Err("Tipo, direção ou permissão de dados recusados.".into()),
        }
    }
}
#[cfg(test)]
#[path = "encrypted_session_tests.rs"]
mod tests;
