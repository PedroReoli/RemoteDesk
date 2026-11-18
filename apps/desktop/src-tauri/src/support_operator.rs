//! Guided operator access; trust pins are retained with DPAPI, bearer credentials are not.
use crate::{
    agent_identity, agent_pairing, operator_identity, operator_store::Store, support_host::valid_id,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
use zeroize::Zeroizing;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Profile {
    user_id: String,
    name: String,
    public_key: Option<String>,
    version: u32,
}
async fn profile(base: &str, token: &str) -> Result<Profile, String> {
    if token.is_empty() || token.len() > 8192 {
        return Err("Entre novamente para continuar.".into());
    }
    let profile: Profile = agent_pairing::response(
        agent_pairing::client()?
            .get(format!("{base}/api/v1/support/me"))
            .bearer_auth(token)
            .send()
            .await
            .map_err(|_| "Conta do prestador indisponível.")?,
    )
    .await?;
    valid_id(&profile.user_id)?;
    if profile.name.len() > 512 || profile.name.chars().any(char::is_control) {
        return Err("Nome da conta inválido.".into());
    }
    Ok(profile)
}

#[tauri::command]
pub async fn support_operator_login(
    app: tauri::AppHandle,
    api_url: String,
    email: String,
    password: String,
) -> Result<Value, String> {
    let base = agent_pairing::origin(&api_url)?;
    if !base.starts_with("https://") {
        return Err("A conta do prestador exige uma API HTTPS.".into());
    }
    let relay = app.state::<crate::relay_client::RelayState>();
    relay.stop_for_request(None);
    if !relay.io_idle() {
        return Err("Aguarde o encerramento da sessão antes de entrar.".into());
    }
    let password = Zeroizing::new(password);
    let (token, user) = operator_identity::login(&base, email.trim(), &password).await?;
    let remote = profile(&base, &token).await?;
    if remote.user_id != user {
        return Err("Conta retornada não corresponde à autenticação.".into());
    }
    let root = operator_identity::directory(&app)?;
    let register = {
        let store = Store::open(&root, &base, &user)?;
        let mut journal = store.load()?;
        if let Some(public) = &remote.public_key {
            if journal.status == "REGISTER_PENDING"
                && journal.expected.and_then(|v| v.checked_add(1)) == Some(remote.version)
                && journal.candidate.as_ref().is_some_and(|seed| {
                    agent_identity::public_key(&ed25519_dalek::SigningKey::from_bytes(seed))
                        .is_ok_and(|p| &p == public)
                })
            {
                journal.active = journal.candidate.take();
                journal.expected = None;
                journal.version = remote.version;
                journal.status = "REGISTERED".into();
                store.save(&journal)?;
            }
            let key = journal.active.as_ref().filter(|_| journal.status == "REGISTERED" && journal.version == remote.version)
                .ok_or("Esta conta possui identidade em outro Windows ou uma alteração pendente. Use as configurações avançadas; nenhuma chave foi substituída.")?;
            if agent_identity::public_key(&ed25519_dalek::SigningKey::from_bytes(key))? != *public {
                return Err("A identidade deste Windows difere da conta. Nenhuma rotação foi feita automaticamente.".into());
            }
            false
        } else {
            if remote.version != 0
                || !matches!(
                    journal.status.as_str(),
                    "NOT_REGISTERED" | "REGISTER_PENDING"
                )
            {
                return Err("Identidade bloqueada ou revogada. Revise o acesso nas configurações avançadas.".into());
            }
            true
        }
    };
    if register {
        operator_identity::register(&root, &base, email.trim(), &password, 0).await?;
    }
    let local = crate::mutual_pin::operator_key(&root, &base, &user)?;
    let payload = token.split('.').nth(1).ok_or("Credencial inválida.")?;
    let claims: Value = serde_json::from_slice(
        &URL_SAFE_NO_PAD
            .decode(payload)
            .map_err(|_| "Credencial inválida.")?,
    )
    .map_err(|_| "Credencial inválida.")?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "Relógio inválido.")?
        .as_secs();
    let expires = claims["exp"]
        .as_u64()
        .ok_or("Validade inválida.")?
        .saturating_sub(now);
    if expires == 0 || expires > 900 {
        return Err("Credencial expirada ou inválida.".into());
    }
    Ok(
        json!({"accessToken":token.as_str(),"expiresIn":expires,"userId":user,"name":remote.name,
        "fingerprint":agent_identity::fingerprint(&local)?}),
    )
}

#[derive(Serialize, Deserialize)]
struct Pin {
    public: String,
    until: Option<u64>,
}
fn now() -> Result<u64, String> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "Relógio inválido.")?
        .as_secs())
}
fn pins(
    root: &Path,
    base: &str,
    user: &str,
    update: Option<(&str, &str, bool)>,
    lookup: Option<&str>,
) -> Result<Option<String>, String> {
    fs::create_dir_all(root).map_err(|_| "Armazenamento de vínculos indisponível.")?;
    let context = json!(["remotedesk-support-pins:v1", base, user]).to_string();
    let lock_path = root.join(format!("{:x}.lock", Sha256::digest(context.as_bytes())));
    let lock = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(lock_path)
        .map_err(|_| "Lock dos vínculos indisponível.")?;
    lock.try_lock()
        .map_err(|_| "Outra operação de vínculo está em andamento. Tente novamente.")?;
    let path = root.join(format!("{:x}.dpapi", Sha256::digest(context.as_bytes())));
    let mut records: BTreeMap<String, Pin> = if path.exists() {
        let metadata = fs::symlink_metadata(&path).map_err(|_| "Vínculos indisponíveis.")?;
        if !metadata.is_file() || metadata.len() > 65536 {
            return Err("Arquivo de vínculos inválido.".into());
        }
        let bytes = fs::read(&path).map_err(|_| "Vínculos indisponíveis.")?;
        serde_json::from_slice(&agent_identity::dpapi(&bytes, context.as_bytes(), false)?)
            .map_err(|_| "Vínculos corrompidos; conexão bloqueada.")?
    } else {
        BTreeMap::new()
    };
    let time = now()?;
    records.retain(|_, pin| pin.until.is_none_or(|until| until > time));
    if let Some((id, public, recurring)) = update {
        crate::mutual_handshake::trusted_peer(public)?;
        if let Some(previous) = records.get(id) {
            if previous.public != public {
                return Err("A chave do computador autorizado mudou. Peça um novo código.".into());
            }
        }
        records.insert(
            id.into(),
            Pin {
                public: public.into(),
                until: if recurring { None } else { Some(time + 600) },
            },
        );
        if records.len() > 200 {
            return Err("Limite local de vínculos atingido. Revise as autorizações.".into());
        }
        let raw = Zeroizing::new(serde_json::to_vec(&records).map_err(|_| "Vínculos inválidos.")?);
        let encrypted = agent_identity::dpapi(&raw, context.as_bytes(), true)?;
        let mut temp =
            tempfile::NamedTempFile::new_in(root).map_err(|_| "Falha ao preparar vínculos.")?;
        temp.write_all(&encrypted)
            .and_then(|_| temp.as_file().sync_all())
            .map_err(|_| "Falha ao salvar vínculos.")?;
        temp.persist(&path)
            .map_err(|_| "Falha ao publicar vínculos.")?;
    }
    Ok(lookup.and_then(|id| records.get(id).map(|p| p.public.clone())))
}
fn pin_root(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|p| p.join("support-pins"))
        .map_err(|_| "Armazenamento indisponível.".into())
}
fn code_key(code: &str) -> Result<String, String> {
    let parts: Vec<_> = code.split('.').collect();
    if parts.len() != 3
        || parts[0] != "RD1"
        || parts[1].len() != 59
        || parts[2].len() != 22
        || URL_SAFE_NO_PAD.decode(parts[2]).is_err()
    {
        return Err("Código inválido. Copie o código completo recebido.".into());
    }
    crate::mutual_handshake::trusted_peer(parts[1])?;
    Ok(parts[1].into())
}

#[tauri::command]
pub async fn support_operator_call(
    app: tauri::AppHandle,
    api_url: String,
    token: String,
    action: String,
    id: Option<String>,
    code: Option<String>,
) -> Result<Value, String> {
    let base = agent_pairing::origin(&api_url)?;
    let token = Zeroizing::new(token);
    let code = Zeroizing::new(code.unwrap_or_default());
    let http = agent_pairing::client()?;
    let id = id.unwrap_or_default();
    if !id.is_empty() {
        valid_id(&id)?;
    }
    let expected = if action == "redeem" {
        Some(code_key(code.trim())?)
    } else {
        None
    };
    let request = match action.as_str() {
        "redeem" => http
            .post(format!("{base}/api/v1/support/redeem"))
            .json(&json!({
                "code": code.trim(),
                "clientVersion": env!("CARGO_PKG_VERSION")
            })),
        "connections" => http.get(format!("{base}/api/v1/support/connections")),
        "request" if !id.is_empty() => http
            .post(format!("{base}/api/v1/support/connections/{id}/request"))
            .json(&json!({
                "clientVersion": env!("CARGO_PKG_VERSION")
            })),
        "forget" if !id.is_empty() => {
            app.state::<crate::relay_client::RelayState>()
                .stop_for_request(None);
            http.post(format!("{base}/api/v1/support/connections/{id}/revoke"))
        }
        "status" if !id.is_empty() => http.get(format!("{base}/api/v1/session-requests/mine/{id}")),
        "audit" if !id.is_empty() => {
            http.get(format!("{base}/api/v1/session-requests/mine/{id}/audit"))
        }
        "revoke" if !id.is_empty() => {
            app.state::<crate::relay_client::RelayState>()
                .stop_for_request(Some(&id));
            http.post(format!("{base}/api/v1/session-requests/mine/{id}/revoke"))
        }
        _ => return Err("Operação de prestador inválida.".into()),
    };
    let result: Value = agent_pairing::response_limited(
        request
            .bearer_auth(token.as_str())
            .send()
            .await
            .map_err(|_| "Operação não confirmada. Confira a conexão e atualize o pedido.")?,
        65536,
    )
    .await?;
    if matches!(action.as_str(), "redeem" | "request") {
        let profile = profile(&base, &token).await?;
        let request_id = result["request"]["id"].as_str().ok_or("Pedido inválido.")?;
        valid_id(request_id)?;
        let connection = result["request"]["supportCodeId"]
            .as_str()
            .ok_or("Vínculo inválido.")?;
        valid_id(connection)?;
        let public = result["hostPublicKey"]
            .as_str()
            .ok_or("Identidade do computador indisponível.")?;
        let root = pin_root(&app)?;
        if let Some(expected) = &expected {
            if public != expected {
                return Err(
                    "A chave retornada não corresponde ao código recebido. Não conecte.".into(),
                );
            }
        } else if pins(
            &root,
            &base,
            &profile.user_id,
            None,
            Some(&format!("connection:{id}")),
        )?
        .as_deref()
            != Some(public)
        {
            return Err(
                "Vínculo local ausente ou alterado. Peça um novo código ao computador atendido."
                    .into(),
            );
        }
        if result["mode"].as_str() == Some("RECURRING") {
            pins(
                &root,
                &base,
                &profile.user_id,
                Some((&format!("connection:{connection}"), public, true)),
                None,
            )?;
        }
        pins(
            &root,
            &base,
            &profile.user_id,
            Some((&format!("request:{request_id}"), public, false)),
            None,
        )?;
    }
    Ok(result)
}

#[tauri::command]
pub async fn connect_support_operator(
    app: tauri::AppHandle,
    api_url: String,
    request_id: String,
    token: String,
) -> Result<crate::relay_client::RelayStatus, String> {
    valid_id(&request_id)?;
    let base = agent_pairing::origin(&api_url)?;
    let token = Zeroizing::new(token);
    let account = profile(&base, &token).await?;
    let public = pins(
        &pin_root(&app)?,
        &base,
        &account.user_id,
        None,
        Some(&format!("request:{request_id}")),
    )?
    .ok_or(
        "Identidade não foi obtida de um código conferido neste Windows. Solicite novo pedido."
            .to_string(),
    )?;
    let remote: Value = agent_pairing::response(
        agent_pairing::client()?
            .get(format!(
                "{base}/api/v1/support/mine/requests/{request_id}/peer"
            ))
            .bearer_auth(token.as_str())
            .send()
            .await
            .map_err(|_| "Não foi possível conferir a identidade remota.")?,
    )
    .await?;
    if remote["publicKey"].as_str() != Some(&public) {
        return Err("A identidade remota mudou; acesso bloqueado.".into());
    }
    let relay = app.state::<crate::relay_client::RelayState>();
    crate::relay_client::start(
        app.clone(),
        &relay,
        base,
        request_id,
        Some(token),
        3002,
        public,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn codes_must_include_an_ed25519_host_identity() {
        for bad in [
            "123456",
            "RD1.bad.bad",
            "https://example.test/?token=secret",
        ] {
            assert!(code_key(bad).is_err());
        }
        let key = ed25519_dalek::SigningKey::from_bytes(&[8; 32]);
        let public = agent_identity::public_key(&key).unwrap();
        assert_eq!(
            code_key(&format!("RD1.{public}.{}", URL_SAFE_NO_PAD.encode([7; 16]))).unwrap(),
            public
        );
    }
    #[cfg(windows)]
    #[test]
    fn persisted_pins_reject_changes_and_bind_origin_and_account() {
        let root = tempfile::tempdir().unwrap();
        let public =
            agent_identity::public_key(&ed25519_dalek::SigningKey::from_bytes(&[8; 32])).unwrap();
        let other =
            agent_identity::public_key(&ed25519_dalek::SigningKey::from_bytes(&[9; 32])).unwrap();
        pins(
            root.path(),
            "https://test.invalid",
            "u1",
            Some(("connection:c1", &public, true)),
            None,
        )
        .unwrap();
        assert_eq!(
            pins(
                root.path(),
                "https://test.invalid",
                "u1",
                None,
                Some("connection:c1")
            )
            .unwrap(),
            Some(public)
        );
        assert!(pins(
            root.path(),
            "https://test.invalid",
            "u1",
            Some(("connection:c1", &other, true)),
            None
        )
        .is_err());
        assert!(pins(
            root.path(),
            "https://test.invalid",
            "u2",
            None,
            Some("connection:c1")
        )
        .unwrap()
        .is_none());
    }
}
