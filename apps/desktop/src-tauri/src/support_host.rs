//! Accountless host enrollment. Credentials and signatures never leave the native boundary.
use crate::{agent_identity, agent_pairing, host_consent::ConsentState, relay_client::RelayState};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand_core::{OsRng, RngCore};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::Manager;
use zeroize::Zeroizing;

fn device_id(public: &str) -> String {
    format!(
        "rd-{}",
        &format!("{:x}", Sha256::digest(public.as_bytes()))[..32]
    )
}
fn directory(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    // Preserve all prior administratively paired keys in the original directory.
    Ok(agent_pairing::directory(app)?.join("support-host"))
}
pub(crate) fn host_key(
    app: &tauri::AppHandle,
    base: &str,
    device: &str,
) -> Result<ed25519_dalek::SigningKey, String> {
    let root = directory(app)?;
    if agent_identity::has_key(&root, base)? {
        let key = agent_identity::load_key(&root, base, false)?;
        if device_id(&agent_identity::public_key(&key)?) == device {
            return Ok(key);
        }
    }
    agent_identity::load_key(&agent_pairing::directory(app)?, base, false)
}
fn random(size: usize) -> Result<String, String> {
    let mut bytes = Zeroizing::new(vec![0u8; size]);
    OsRng
        .try_fill_bytes(&mut bytes)
        .map_err(|_| "Gerador seguro indisponível.")?;
    Ok(URL_SAFE_NO_PAD.encode(&*bytes))
}
pub(crate) fn valid_id(id: &str) -> Result<(), String> {
    if id.is_empty()
        || id.len() > 128
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Identificador de suporte inválido.".into());
    }
    Ok(())
}
pub(crate) async fn credentials(
    app: &tauri::AppHandle,
    base: &str,
) -> Result<agent_pairing::AgentCredentials, String> {
    let auth = app.state::<agent_pairing::PairingState>();
    let _guard = auth
        .gate
        .try_lock()
        .map_err(|_| "Preparação em andamento. Tente novamente.")?;
    let root = directory(app)?;
    let key = agent_identity::load_key(&root, base, false)?;
    let device = device_id(&agent_identity::public_key(&key)?);
    app.state::<ConsentState>()
        .native_audit
        .ensure_identity(base, &device)?;
    if let Ok(current) = auth.credentials().await {
        if current.origin != base || current.device != device {
            return Err(
                "Outra identidade está ativa. Encerre o acesso antes de mudar de configuração."
                    .into(),
            );
        }
        let active = app.state::<crate::relay_client::RelayState>().status()?;
        if current.expires > Instant::now() + Duration::from_secs(15)
            || (active.role == "agent"
                && matches!(
                    active.state.as_str(),
                    "connecting" | "handshaking" | "ready"
                ))
        {
            return Ok(current);
        }
    }
    agent_pairing::authenticate(&auth, &root, base, &device).await?;
    auth.credentials().await
}

#[tauri::command]
pub async fn prepare_support_host(app: tauri::AppHandle, api_url: String) -> Result<Value, String> {
    let base = agent_pairing::origin(&api_url)?;
    let relay = app.state::<RelayState>();
    let current = relay.status()?;
    if !relay.io_idle() || !matches!(current.state.as_str(), "closed" | "error" | "") {
        return Err("Encerre a conexão atual antes de preparar este computador.".into());
    }
    let auth = app.state::<agent_pairing::PairingState>();
    let _guard = auth
        .gate
        .try_lock()
        .map_err(|_| "Preparação em andamento.")?;
    let root = directory(&app)?;
    let key = agent_identity::load_key(&root, &base, true)?;
    let public = agent_identity::public_key(&key)?;
    let device = device_id(&public);
    app.state::<ConsentState>()
        .native_audit
        .ensure_identity(&base, &device)?;
    let hostname: String = std::env::var("COMPUTERNAME")
        .unwrap_or_else(|_| "Computador Windows".into())
        .chars()
        .filter(|c| !c.is_control())
        .take(128)
        .collect();
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "Relógio inválido.")?
        .as_millis() as u64;
    let nonce = random(32)?;
    let transcript = json!(["remotedesk-host:v1", public, timestamp, nonce, hostname]).to_string();
    let signature = agent_identity::sign(&key, &transcript);
    let received: Value = agent_pairing::response(agent_pairing::client()?.post(format!("{base}/api/v1/support/enroll"))
        .json(&json!({"publicKey":public,"signature":signature,"timestamp":timestamp,"nonce":nonce,"hostname":hostname}))
        .send().await.map_err(|_| "Não foi possível preparar este computador na API.")?).await?;
    if received["deviceId"].as_str() != Some(&device)
        || received["publicKey"].as_str() != Some(&public)
    {
        return Err("Identidade retornada não corresponde a este Windows.".into());
    }
    agent_pairing::authenticate(&auth, &root, &base, &device).await?;
    Ok(
        json!({"deviceId":device,"hostname":hostname,"fingerprint":agent_identity::fingerprint(&key)?}),
    )
}

#[tauri::command]
pub async fn restore_support_host(
    app: tauri::AppHandle,
    api_url: String,
) -> Result<Option<Value>, String> {
    let base = agent_pairing::origin(&api_url)?;
    let root = directory(&app)?;
    if !agent_identity::has_key(&root, &base)? {
        return Ok(None);
    }
    let auth = credentials(&app, &base).await?;
    // Identity refresh never restores a local decision, a lease or media.
    Ok(Some(json!({"deviceId":auth.device})))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Peer {
    pub public_key: String,
    pub operator_name: String,
    pub request_id: String,
    pub recurring_pending: bool,
}
pub(crate) async fn peer(
    credentials: &agent_pairing::AgentCredentials,
    id: &str,
) -> Result<Peer, String> {
    valid_id(id)?;
    let peer: Peer = agent_pairing::response(
        agent_pairing::client()?
            .get(format!(
                "{}/api/v1/support/host/requests/{id}/peer",
                credentials.origin
            ))
            .bearer_auth(credentials.token.as_str())
            .send()
            .await
            .map_err(|_| "Identidade do prestador indisponível.")?,
    )
    .await?;
    if peer.request_id != id
        || peer.operator_name.len() > 512
        || peer.operator_name.chars().any(char::is_control)
    {
        return Err("Identidade do prestador inválida.".into());
    }
    crate::mutual_handshake::trusted_peer(&peer.public_key)?;
    Ok(peer)
}

#[tauri::command]
pub async fn support_host_call(
    app: tauri::AppHandle,
    api_url: String,
    action: String,
    id: Option<String>,
    mode: Option<String>,
    scope: Option<String>,
    acknowledged: Option<bool>,
) -> Result<Value, String> {
    let base = agent_pairing::origin(&api_url)?;
    if action == "revoke" {
        app.state::<RelayState>().stop_for_request(None);
    }
    let auth = credentials(&app, &base).await?;
    let http = agent_pairing::client()?;
    let mut plain_code = None;
    let request = match action.as_str() {
        "snapshot" => http.get(format!("{base}/api/v1/support/host")),
        "create" => {
            let mode = mode.as_deref().unwrap_or("ONCE");
            let scope = scope.as_deref().unwrap_or("VIEW");
            if !matches!(mode, "ONCE" | "RECURRING")
                || !matches!(scope, "VIEW" | "CONTROL")
                || (mode == "RECURRING" && acknowledged != Some(true))
            {
                return Err("Confirme a permissão e o aviso de autorização recorrente.".into());
            }
            let key = agent_identity::load_key(&directory(&app)?, &base, false)?;
            let code = Zeroizing::new(format!(
                "RD1.{}.{}",
                agent_identity::public_key(&key)?,
                random(16)?
            ));
            let body = Zeroizing::new(
                json!({
                    "code": code.as_str(),
                    "mode": mode,
                    "scope": scope,
                    "acknowledged": acknowledged.unwrap_or(false),
                    "clientVersion": env!("CARGO_PKG_VERSION")
                })
                .to_string(),
            );
            plain_code = Some(code);
            http.post(format!("{base}/api/v1/support/host/codes"))
                .header("content-type", "application/json")
                .body(body.to_string())
        }
        "revoke" => {
            let id = id.as_deref().ok_or("Autorização não informada.")?;
            valid_id(id)?;
            http.post(format!("{base}/api/v1/support/host/codes/{id}/revoke"))
        }
        _ => return Err("Operação de suporte desconhecida.".into()),
    };
    let mut result: Value = agent_pairing::response_limited(
        request
            .bearer_auth(auth.token.as_str())
            .send()
            .await
            .map_err(|_| {
                "Operação não confirmada pela API. Atualize o estado antes de continuar."
            })?,
        65536,
    )
    .await?;
    if let Some(code) = plain_code {
        result["code"] = Value::String(code.to_string());
    }
    Ok(result)
}

#[tauri::command]
pub async fn connect_support_host(
    app: tauri::AppHandle,
    api_url: String,
    request_id: String,
) -> Result<crate::relay_client::RelayStatus, String> {
    let base = agent_pairing::origin(&api_url)?;
    let auth = credentials(&app, &base).await?;
    let remote = peer(&auth, &request_id).await?;
    let relay = app.state::<RelayState>();
    crate::relay_client::start(
        app.clone(),
        &relay,
        base,
        request_id,
        None,
        3002,
        remote.public_key,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn support_ids_are_stable_and_urls_cannot_be_injected() {
        assert_eq!(device_id("public-test"), device_id("public-test"));
        assert_ne!(device_id("public-test"), device_id("another-key"));
        for bad in ["../peer", "a?token=x", "", "a/b", "a\n"] {
            assert!(valid_id(bad).is_err());
        }
        assert!(valid_id("request-123_456").is_ok());
    }
}
