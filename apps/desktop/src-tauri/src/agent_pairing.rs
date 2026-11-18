use crate::{
    agent_confirmation,
    agent_identity::{fingerprint, load_key, public_key, sign},
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand_core::{OsRng, RngCore};
use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::Arc,
    time::{Duration, Instant},
};
use tauri::{Manager, State};
use tokio::sync::Mutex;
use zeroize::Zeroizing;

// Deliberately not exposed through IPC, persisted, logged, or attached to MCP.
struct AgentToken {
    _value: Zeroizing<String>,
    _origin: String,
    _device: String,
    _expires: Instant,
}
#[derive(Default)]
pub struct PairingState {
    pub(crate) gate: Mutex<()>,
    token: Arc<Mutex<Option<AgentToken>>>,
}

// Crate-only credentials for fixed native session-request endpoints. Never IPC.
pub(crate) struct AgentCredentials {
    pub token: Zeroizing<String>,
    pub origin: String,
    pub device: String,
    pub expires: Instant,
}
impl PairingState {
    #[cfg(test)]
    pub(crate) fn test_identity(origin: &str, device: &str) -> Self {
        Self {
            gate: Mutex::new(()),
            token: Arc::new(Mutex::new(Some(AgentToken {
                _value: Zeroizing::new("example-session-test-only".into()),
                _origin: origin.into(),
                _device: device.into(),
                _expires: Instant::now() + Duration::from_secs(120),
            }))),
        }
    }
    #[cfg(test)]
    pub(crate) async fn clear_test_identity(&self) {
        *self.token.lock().await = None;
    }
    pub(crate) async fn credentials(&self) -> Result<AgentCredentials, String> {
        let slot = self.token.lock().await;
        let token = slot
            .as_ref()
            .filter(|t| t._expires > Instant::now())
            .ok_or("Verifique a identidade do agente na aba Pareamento antes de continuar.")?;
        Ok(AgentCredentials {
            token: Zeroizing::new(token._value.to_string()),
            origin: token._origin.clone(),
            device: token._device.clone(),
            expires: token._expires,
        })
    }
    pub(crate) async fn current(&self, credentials: &AgentCredentials) -> bool {
        self.token.lock().await.as_ref().is_some_and(|t| {
            t._expires > Instant::now()
                && t._expires == credentials.expires
                && t._origin == credentials.origin
                && t._device == credentials.device
        })
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IdentityResult {
    device_id: String,
    status: &'static str,
    expires_in: u64,
    fingerprint: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Challenge {
    challenge_id: String,
    nonce: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Me {
    device_id: String,
}

pub(crate) fn origin(input: &str) -> Result<String, String> {
    if input.len() > 2048 {
        return Err("Origem da API excedeu o limite.".into());
    }
    let url = Url::parse(input).map_err(|_| "URL da API inválida.")?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if (url.scheme() != "https" && !(cfg!(debug_assertions) && url.scheme() == "http" && loopback))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
        || url.host_str().is_none()
    {
        return Err("Use a origem HTTPS da API, sem caminho ou credenciais. HTTP local é exclusivo do desenvolvimento.".into());
    }
    Ok(url.origin().ascii_serialization())
}

fn validate_device(device: &str) -> Result<(), String> {
    if device.is_empty() || device.len() > 128 || device.chars().any(|c| c.is_control() || c == ':')
    {
        return Err("ID do dispositivo inválido.".into());
    }
    Ok(())
}
fn uuid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(i, b)| {
            if [8, 13, 18, 23].contains(&i) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
fn nonce(value: &str) -> bool {
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
    value.len() == 43
        && URL_SAFE_NO_PAD
            .decode(value)
            .is_ok_and(|b| b.len() == 32 && URL_SAFE_NO_PAD.encode(b) == value)
}
pub(crate) fn client() -> Result<Client, String> {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| "Não foi possível preparar a conexão TLS.".into())
}
pub(crate) async fn response<T: serde::de::DeserializeOwned>(
    reply: reqwest::Response,
) -> Result<T, String> {
    response_limited(reply, 16384).await
}
pub(crate) async fn response_limited<T: serde::de::DeserializeOwned>(
    reply: reqwest::Response,
    limit: usize,
) -> Result<T, String> {
    if !reply.status().is_success() {
        let status = reply.status().as_u16();
        let mut reply = reply;
        let mut body = Zeroizing::new(Vec::new());
        while let Ok(Some(chunk)) = reply.chunk().await {
            if body.len() + chunk.len() > 1024 {
                body.clear();
                break;
            }
            body.extend_from_slice(&chunk);
        }
        let code = serde_json::from_slice::<serde_json::Value>(&body)
            .ok()
            .and_then(|v| v.get("code").and_then(|c| c.as_str()).map(str::to_owned));
        // Never echo the server body, invitation, signature, URL or bearer token.
        let message = match code.as_deref() {
            Some("CODE_EXPIRED") => "Este código de suporte expirou. Peça um novo código à pessoa atendida.",
            Some("CODE_CONSUMED") => "Este código já foi utilizado ou cancelado. Peça um novo código.",
            Some("CODE_NOT_FOUND") => "Código de suporte não reconhecido. Confira se o código completo foi copiado.",
            Some("ACTIVE_REQUEST_EXISTS") => "Já existe um pedido ativo para este computador. Aguarde a decisão ou cancele o pedido atual.",
            Some("CONNECTION_REVOKED") => "Este vínculo recorrente foi revogado ou a identidade mudou. Peça um novo código.",
            Some("OPERATOR_IDENTITY_REQUIRED") => "A identidade criptográfica da sua conta precisa ser preparada ou revisada antes de atender.",
            Some("HOST_IDENTITY_INVALID") => "A identidade do computador atendido expirou ou mudou. Peça um novo código.",
            Some("RATE_LIMITED") => "Muitas tentativas em sequência. Aguarde um minuto antes de tentar novamente.",
            _ => {
                return Err(format!(
                    "API recusou a operação (HTTP {status}). Confira convite, identidade e permissões."
                ))
            }
        };
        return Err(message.into());
    }
    let mut reply = reply;
    let mut data = Zeroizing::new(Vec::new());
    while let Some(chunk) = reply
        .chunk()
        .await
        .map_err(|_| "Falha ao ler resposta da API.")?
    {
        if data.len() + chunk.len() > limit {
            return Err("Resposta da API excedeu o limite.".into());
        }
        data.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&data).map_err(|_| "Resposta da API incompatível com o contrato.".into())
}
pub(crate) fn directory(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|p| p.join("agent-identity"))
        .map_err(|_| "Armazenamento local indisponível.".into())
}

pub(crate) async fn authenticate(
    state: &PairingState,
    root: &std::path::Path,
    base: &str,
    device: &str,
) -> Result<IdentityResult, String> {
    // A failed refresh must not leave a formerly valid token in the process.
    *state.token.lock().await = None;
    let key = load_key(root, base, false)?;
    let http = client()?;
    let challenge: Challenge = response(
        http.post(format!("{base}/api/v1/agent-auth/challenge"))
            .json(&challenge_proof(&key, device)?)
            .send()
            .await
            .map_err(|_| "Falha na conexão segura com a API.")?,
    )
    .await?;
    if !uuid(&challenge.challenge_id) || !nonce(&challenge.nonce) {
        return Err("Desafio da API inválido.".into());
    }
    let signature = sign(
        &key,
        &format!(
            "remotedesk-agent-auth:v1:{device}:{}:{}",
            challenge.challenge_id, challenge.nonce
        ),
    );
    let received: TokenResponse = response(http.post(format!("{base}/api/v1/agent-auth/verify"))
        .json(&serde_json::json!({ "deviceId": device, "challengeId": challenge.challenge_id, "nonce": challenge.nonce, "signature": signature }))
        .send().await.map_err(|_| "Falha na conexão segura com a API.")?).await?;
    let token = Zeroizing::new(received.access_token);
    if token.is_empty() || received.expires_in == 0 || received.expires_in > 120 {
        return Err("Credencial de agente inválida.".into());
    }
    let expires = Instant::now() + Duration::from_secs(received.expires_in);
    let me: Me = response(
        http.get(format!("{base}/api/v1/agent-auth/me"))
            .bearer_auth(token.as_str())
            .send()
            .await
            .map_err(|_| "Falha na verificação da identidade.")?,
    )
    .await?;
    if me.device_id != device {
        return Err("Identidade retornada não corresponde ao dispositivo.".into());
    }
    let expires_in = expires.saturating_duration_since(Instant::now()).as_secs();
    if expires_in == 0 {
        return Err("Credencial do agente expirou durante a verificação.".into());
    }
    *state.token.lock().await = Some(AgentToken {
        _value: token,
        _origin: base.into(),
        _device: device.into(),
        _expires: expires,
    });
    let slot = Arc::clone(&state.token);
    tokio::spawn(async move {
        tokio::time::sleep(expires.saturating_duration_since(Instant::now())).await;
        let mut token = slot.lock().await;
        if token.as_ref().is_some_and(|t| t._expires <= Instant::now()) {
            *token = None;
        }
    });
    Ok(IdentityResult {
        device_id: device.into(),
        status: "identity_verified_remote_access_blocked",
        expires_in,
        fingerprint: fingerprint(&key)?,
    })
}

fn challenge_proof(
    key: &ed25519_dalek::SigningKey,
    device: &str,
) -> Result<serde_json::Value, String> {
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| "Relógio local inválido. Sincronize o Windows.")?
        .as_millis();
    if timestamp > 9_007_199_254_740_991 {
        return Err("Relógio fora do limite do protocolo.".into());
    }
    let mut random = [0u8; 32];
    OsRng
        .try_fill_bytes(&mut random)
        .map_err(|_| "Gerador aleatório do Windows indisponível.")?;
    let client_nonce = URL_SAFE_NO_PAD.encode(random);
    let signature = sign(
        key,
        &format!("remotedesk-agent-challenge:v1:{device}:{timestamp}:{client_nonce}"),
    );
    Ok(
        serde_json::json!({ "deviceId": device, "timestamp": timestamp as u64, "clientNonce": client_nonce, "signature": signature }),
    )
}

async fn enroll(
    root: &std::path::Path,
    base: &str,
    invitation_id: &str,
    token: &str,
    expected_fingerprint: &str,
) -> Result<(), String> {
    if !uuid(invitation_id) || !nonce(token) {
        return Err("Convite inválido.".into());
    }
    let key = load_key(root, base, true)?;
    if fingerprint(&key)? != expected_fingerprint {
        return Err("A chave local mudou após a conferência. Convite não enviado.".into());
    }
    let public = public_key(&key)?;
    let message = Zeroizing::new(format!(
        "remotedesk-pair:v1:{invitation_id}:{token}:{public}"
    ));
    let signature = sign(&key, &message);
    let body = Zeroizing::new(serde_json::to_string(&serde_json::json!({
        "invitationId": invitation_id, "token": token, "publicKey": public, "signature": signature,
    })).map_err(|_| "Não foi possível preparar a prova.")?);
    #[derive(Deserialize)]
    struct Accepted {
        status: String,
    }
    let accepted: Accepted = response(client()?.post(format!("{base}/api/v1/agent-pairing/accept"))
        .header("content-type", "application/json").body(body.to_string())
        .send().await.map_err(|_| "Resposta não confirmada. O convite pode ter sido consumido; tente verificar a identidade antes de solicitar outro.")?).await?;
    if accepted.status != "paired" {
        return Err("Resposta de pareamento inválida.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn prepare_agent_identity(
    app: tauri::AppHandle,
    state: State<'_, PairingState>,
    api_url: String,
    device_id: String,
) -> Result<agent_confirmation::LocalIdentity, String> {
    let _guard = state
        .gate
        .try_lock()
        .map_err(|_| "Outra operação de identidade está em andamento.")?;
    let base = origin(&api_url)?;
    validate_device(&device_id)?;
    agent_confirmation::prepare(&directory(&app)?, &base, &device_id)
}

#[tauri::command]
// Os argumentos nomeados fazem parte do contrato IPC consumido pelo frontend.
#[allow(clippy::too_many_arguments)]
pub async fn accept_agent_invitation(
    app: tauri::AppHandle,
    state: State<'_, PairingState>,
    consent: State<'_, crate::host_consent::ConsentState>,
    api_url: String,
    device_id: String,
    invitation_id: String,
    token: String,
    expected_fingerprint: String,
) -> Result<IdentityResult, String> {
    let token = Zeroizing::new(token);
    let _guard = state
        .gate
        .try_lock()
        .map_err(|_| "Outra operação de identidade está em andamento.")?;
    let base = origin(&api_url)?;
    validate_device(&device_id)?;
    consent.native_audit.ensure_identity(&base, &device_id)?;
    *state.token.lock().await = None;
    let root = directory(&app)?;
    if !uuid(&invitation_id) || !nonce(&token) {
        return Err("Convite inválido.".into());
    }
    let actual = agent_confirmation::check_fingerprint(&root, &base, &expected_fingerprint)?;
    let confirmed_base = base.clone();
    let confirmed_device = device_id.clone();
    let confirmed_invitation = invitation_id.clone();
    tokio::task::spawn_blocking(move || {
        agent_confirmation::confirm(
            &confirmed_base,
            &confirmed_device,
            &confirmed_invitation,
            &actual,
        )
    })
    .await
    .map_err(|_| "Não foi possível confirmar o pareamento localmente.")??;
    enroll(&root, &base, &invitation_id, &token, &expected_fingerprint).await?;
    authenticate(&state, &root, &base, &device_id).await
        .map_err(|_| "Convite aceito, mas identidade não confirmada. Confira o ID e tente verificar novamente; acesso remoto continua bloqueado.".into())
}

#[tauri::command]
pub async fn authenticate_agent(
    app: tauri::AppHandle,
    state: State<'_, PairingState>,
    consent: State<'_, crate::host_consent::ConsentState>,
    api_url: String,
    device_id: String,
) -> Result<IdentityResult, String> {
    let _guard = state
        .gate
        .try_lock()
        .map_err(|_| "Outra operação de identidade está em andamento.")?;
    let base = origin(&api_url)?;
    validate_device(&device_id)?;
    consent.native_audit.ensure_identity(&base, &device_id)?;
    authenticate(&state, &directory(&app)?, &base, &device_id).await
}

#[tauri::command]
pub async fn clear_agent_auth(
    state: State<'_, PairingState>,
    relay: State<'_, crate::relay_client::RelayState>,
    consent: State<'_, crate::host_consent::ConsentState>,
) -> Result<(), String> {
    consent.native_audit.ensure_no_unconfirmed()?;
    relay.stop_for_request(None);
    let _guard = state
        .gate
        .try_lock()
        .map_err(|_| "Aguarde a operação de identidade terminar.")?;
    *state.token.lock().await = None;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_unsafe_origins_and_malformed_challenges() {
        for url in [
            "http://example.com",
            "https://user:pass@example.com",
            "https://example.com/path",
            "https://example.com/?token=test",
            "file:///local",
        ] {
            assert!(origin(url).is_err());
        }
        assert_eq!(
            origin("https://example.com/").unwrap(),
            "https://example.com"
        );
        assert!(!uuid("invalid"));
        assert!(!nonce(&"!".repeat(43)));
        assert!(validate_device("bad:device").is_err());
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn authenticates_over_http_with_dpapi_key_and_keeps_token_native() {
        use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
        use ed25519_dalek::{Signature, Verifier};
        use tokio::{
            io::{AsyncReadExt, AsyncWriteExt},
            net::TcpListener,
        };
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let root = std::env::temp_dir().join(format!(
            "remotedesk-auth-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let key = load_key(&root, &base, true).unwrap();
        let local = agent_confirmation::prepare(&root, &base, "device-test").unwrap();
        assert_eq!(local.fingerprint, fingerprint(&key).unwrap());
        assert!(agent_confirmation::check_fingerprint(&root, &base, &"0".repeat(64)).is_err());
        assert_eq!(
            agent_confirmation::check_fingerprint(&root, &base, &local.fingerprint).unwrap(),
            local.fingerprint
        );
        let first = challenge_proof(&key, "device-test").unwrap();
        let second = challenge_proof(&key, "device-test").unwrap();
        assert_ne!(first["clientNonce"], second["clientNonce"]);
        assert!(enroll(
            &root,
            &base,
            "00000000-0000-4000-8000-000000000001",
            &URL_SAFE_NO_PAD.encode([7; 32]),
            &"0".repeat(64)
        )
        .await
        .is_err());
        let verifying = key.verifying_key();
        let server = tokio::spawn(async move {
            let challenge = "00000000-0000-4000-8000-000000000001";
            let nonce = URL_SAFE_NO_PAD.encode([7; 32]);
            for step in 0..4 {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut bytes = Vec::new();
                let mut buffer = [0u8; 2048];
                let (head, body) = loop {
                    let count = stream.read(&mut buffer).await.unwrap();
                    assert!(count > 0);
                    bytes.extend_from_slice(&buffer[..count]);
                    if let Some(end) = bytes.windows(4).position(|w| w == b"\r\n\r\n") {
                        let head = String::from_utf8(bytes[..end].to_vec()).unwrap();
                        let length: usize = head
                            .lines()
                            .find_map(|line| {
                                line.to_ascii_lowercase()
                                    .strip_prefix("content-length:")
                                    .map(|v| v.trim().parse().unwrap())
                            })
                            .unwrap_or(0);
                        if bytes.len() >= end + 4 + length {
                            break (head, bytes[end + 4..].to_vec());
                        }
                    }
                };
                let payload = if step == 0 {
                    assert!(head.starts_with("POST /api/v1/agent-pairing/accept "));
                    let body: serde_json::Value = serde_json::from_slice(&body).unwrap();
                    let public = body["publicKey"].as_str().unwrap();
                    assert_eq!(public.len(), 59);
                    let signature = Signature::from_slice(&URL_SAFE_NO_PAD.decode(body["signature"].as_str().unwrap()).unwrap()).unwrap();
                    verifying.verify(format!("remotedesk-pair:v1:{challenge}:{nonce}:{public}").as_bytes(), &signature).unwrap();
                    serde_json::json!({ "status": "paired" })
                } else if step == 1 {
                    assert!(head.starts_with("POST /api/v1/agent-auth/challenge "));
                    let body: serde_json::Value = serde_json::from_slice(&body).unwrap();
                    assert_eq!(body["deviceId"], "device-test");
                    let timestamp = body["timestamp"].as_u64().unwrap();
                    let client_nonce = body["clientNonce"].as_str().unwrap();
                    assert!(super::nonce(client_nonce));
                    let signature = Signature::from_slice(&URL_SAFE_NO_PAD.decode(body["signature"].as_str().unwrap()).unwrap()).unwrap();
                    verifying.verify(format!("remotedesk-agent-challenge:v1:device-test:{timestamp}:{client_nonce}").as_bytes(), &signature).unwrap();
                    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as u64;
                    assert!(now.abs_diff(timestamp) <= 30000);
                    serde_json::json!({ "challengeId": challenge, "nonce": nonce, "expiresAt": "test-only" })
                } else if step == 2 {
                    assert!(head.starts_with("POST /api/v1/agent-auth/verify "));
                    let body: serde_json::Value = serde_json::from_slice(&body).unwrap();
                    let signature = Signature::from_slice(&URL_SAFE_NO_PAD.decode(body["signature"].as_str().unwrap()).unwrap()).unwrap();
                    verifying.verify(format!("remotedesk-agent-auth:v1:device-test:{challenge}:{nonce}").as_bytes(), &signature).unwrap();
                    serde_json::json!({ "accessToken": "example-native-token-test-only", "expiresIn": 120 })
                } else {
                    assert!(head.starts_with("GET /api/v1/agent-auth/me "));
                    assert!(head.to_ascii_lowercase().contains("authorization: bearer example-native-token-test-only"));
                    serde_json::json!({ "deviceId": "device-test" })
                }.to_string();
                stream.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}", payload.len()).as_bytes()).await.unwrap();
            }
        });
        let state = PairingState::default();
        enroll(
            &root,
            &base,
            "00000000-0000-4000-8000-000000000001",
            &URL_SAFE_NO_PAD.encode([7; 32]),
            &fingerprint(&key).unwrap(),
        )
        .await
        .unwrap();
        let result = authenticate(&state, &root, &base, "device-test")
            .await
            .unwrap();
        let json = serde_json::to_string(&result).unwrap();
        assert!(json.contains("identity_verified_remote_access_blocked"));
        assert!(!json.contains("accessToken"));
        assert!(state.token.lock().await.is_some());
        server.await.unwrap();
        // Server is gone: a failed refresh must erase the prior native token.
        assert!(authenticate(&state, &root, &base, "device-test")
            .await
            .is_err());
        assert!(state.token.lock().await.is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
}
