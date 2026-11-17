use crate::{
    agent_identity::{public_key, sign},
    agent_pairing,
    operator_store::{status, OperatorStatus, Store},
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ed25519_dalek::SigningKey;
use rand_core::OsRng;
use serde::Deserialize;
use std::path::Path;
use tauri::Manager;
use zeroize::Zeroizing;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Login {
    access_token: String,
    expires_in: u64,
}
#[derive(Deserialize)]
struct Claims {
    sub: String,
    role: String,
    exp: u64,
}
#[derive(Deserialize)]
struct Registered {
    version: u32,
}
#[derive(Deserialize)]
struct Revoked {
    status: String,
}
fn secure_origin(input: &str) -> Result<String, String> {
    let base = agent_pairing::origin(input)?;
    if !base.starts_with("https://") {
        return Err("Identidade do operador exige HTTPS, inclusive no desenvolvimento.".into());
    }
    Ok(base)
}
fn proof(user: &str, expected: u32, public: &str) -> String {
    serde_json::json!(["remotedesk-operator-key:v1", user, expected, public]).to_string()
}
pub(crate) async fn login(
    base: &str,
    email: &str,
    password: &str,
) -> Result<(Zeroizing<String>, String), String> {
    if email.is_empty()
        || email.len() > 254
        || password.is_empty()
        || password.encode_utf16().count() > 256
    {
        return Err("Credenciais inválidas.".into());
    }
    let body = Zeroizing::new(serde_json::json!({"email":email,"password":password}).to_string());
    let reply: Login = agent_pairing::response(
        agent_pairing::client()?
            .post(format!("{base}/api/v1/auth/login"))
            .header("content-type", "application/json")
            .body(body.to_string())
            .send()
            .await
            .map_err(|_| "Falha ao autenticar conta; nenhuma credencial foi persistida.")?,
    )
    .await?;
    let token = Zeroizing::new(reply.access_token);
    if token.len() > 8192 || !(1..=900).contains(&reply.expires_in) {
        return Err("Resposta de autenticação inválida.".into());
    }
    // Account id comes only from the token just received over authenticated TLS
    // from the login endpoint, never from a renderer-supplied JWT or user id.
    let payload = token.split('.').nth(1).ok_or("Token de conta inválido.")?;
    let decoded = Zeroizing::new(
        URL_SAFE_NO_PAD
            .decode(payload)
            .map_err(|_| "Token de conta inválido.")?,
    );
    let claims: Claims =
        serde_json::from_slice(&decoded).map_err(|_| "Identificação da conta inválida.")?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| "Relógio inválido.")?
        .as_secs();
    if claims.sub.is_empty()
        || claims.sub.len() > 128
        || claims.sub.chars().any(char::is_control)
        || !matches!(claims.role.as_str(), "ADMIN" | "OPERATOR")
        || claims.exp <= now
    {
        return Err("Conta sem permissão ou token expirado.".into());
    }
    Ok((token, claims.sub))
}

pub(crate) async fn register(
    root: &Path,
    base: &str,
    email: &str,
    password: &str,
    expected: u32,
) -> Result<OperatorStatus, String> {
    if expected > 2147483646 {
        return Err("Versão inválida.".into());
    }
    let (token, user) = login(base, email, password).await?;
    let store = Store::open(root, base, &user)?;
    let mut journal = store.load()?;
    if journal.status == "REVOKE_PENDING" {
        return Err("Reconcilie a revogação pendente antes de cadastrar outra chave.".into());
    }
    if journal.expected != Some(expected) || journal.candidate.is_none() {
        journal.candidate = Some(SigningKey::generate(&mut OsRng).to_bytes());
    }
    journal.expected = Some(expected);
    journal.status = "REGISTER_PENDING".into();
    store.save(&journal)?; // Persist candidate BEFORE sending proof. Never publish active on timeout.
    let key = SigningKey::from_bytes(
        journal
            .candidate
            .as_ref()
            .ok_or("Chave candidata indisponível.")?,
    );
    let public = public_key(&key)?;
    let signature = sign(&key, &proof(&user, expected, &public));
    let body = Zeroizing::new(serde_json::json!({"password":password,"publicKey":public,"expectedVersion":expected,"signature":signature}).to_string());
    let reply: Registered = agent_pairing::response(
        agent_pairing::client()?
            .post(format!("{base}/api/v1/operator-identity/"))
            .bearer_auth(token.as_str())
            .header("content-type", "application/json")
            .body(body.to_string())
            .send()
            .await
            .map_err(|_| "Cadastro não confirmado; chave permanece pendente e bloqueada.")?,
    )
    .await?;
    if reply.version != expected + 1 {
        return Err("Versão retornada incompatível; chave permanece bloqueada.".into());
    }
    journal.version = reply.version;
    journal.active = journal.candidate.take();
    journal.expected = None;
    journal.status = "REGISTERED".into();
    store.save(&journal)?;
    status(base, &user, &journal)
}

async fn revoke(
    root: &Path,
    base: &str,
    user: &str,
    email: &str,
    password: &str,
) -> Result<OperatorStatus, String> {
    let store = Store::open(root, base, user)?;
    let mut journal = store.load()?;
    journal.status = "REVOKE_PENDING".into();
    store.save(&journal)?; // Local stop survives failed login/network and process restart.
    let (token, actor) = login(base, email, password).await?;
    if actor != user {
        return Err("Conta autenticada não corresponde à identidade bloqueada localmente.".into());
    }
    let body = Zeroizing::new(serde_json::json!({"password":password}).to_string());
    let reply: Revoked = agent_pairing::response(
        agent_pairing::client()?
            .post(format!("{base}/api/v1/operator-identity/revoke"))
            .bearer_auth(token.as_str())
            .header("content-type", "application/json")
            .body(body.to_string())
            .send()
            .await
            .map_err(|_| "Revogação pendente; bloqueio local preservado.")?,
    )
    .await?;
    if reply.status != "revoked" {
        return Err("Revogação não confirmada; bloqueio local preservado.".into());
    }
    journal.status = "REVOKED".into();
    journal.active = None;
    journal.candidate = None;
    journal.expected = None;
    store.save(&journal)?;
    status(base, user, &journal)
}
pub(crate) fn directory(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|p| p.join("operator-identity"))
        .map_err(|_| "Armazenamento nativo indisponível.".into())
}
#[tauri::command]
pub async fn register_operator_identity(
    app: tauri::AppHandle,
    api_url: String,
    email: String,
    password: String,
    expected_version: u32,
) -> Result<OperatorStatus, String> {
    app.state::<crate::relay_client::RelayState>()
        .stop_for_request(None);
    let password = Zeroizing::new(password);
    register(
        &directory(&app)?,
        &secure_origin(&api_url)?,
        &email,
        &password,
        expected_version,
    )
    .await
}
#[tauri::command]
pub async fn revoke_operator_identity(
    app: tauri::AppHandle,
    api_url: String,
    user_id: String,
    email: String,
    password: String,
) -> Result<OperatorStatus, String> {
    app.state::<crate::relay_client::RelayState>()
        .stop_for_request(None);
    let password = Zeroizing::new(password);
    revoke(
        &directory(&app)?,
        &secure_origin(&api_url)?,
        &user_id,
        &email,
        &password,
    )
    .await
}
#[tauri::command]
pub fn operator_identity_status(
    app: tauri::AppHandle,
    api_url: String,
    user_id: String,
) -> Result<OperatorStatus, String> {
    let base = secure_origin(&api_url)?;
    let store = Store::open(&directory(&app)?, &base, &user_id)?;
    status(&base, &user_id, &store.load()?)
}
#[cfg(test)]
#[path = "operator_identity_tests.rs"]
mod tests;
