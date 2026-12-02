use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const DPAPI_CONTEXT: &[u8] = b"remotedesk-mcp-oauth-v1";
pub const TOKEN_TTL: Duration = Duration::from_secs(7 * 24 * 60 * 60);

#[derive(Clone, Serialize, Deserialize)]
pub struct PersistedToken {
    pub token: String,
    pub client_id: String,
    pub expires_epoch_ms: u64,
}

#[derive(Serialize, Deserialize)]
pub struct PersistedOAuthState {
    pub approval_code: String,
    pub tokens: Vec<PersistedToken>,
}

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn state_file_path() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(|d| {
            PathBuf::from(d)
                .join("Domus RemoteDesk")
                .join("mcp-oauth-state.dpapi")
        })
        .unwrap_or_else(|| PathBuf::from("mcp-oauth-state.dpapi"))
}

#[cfg(windows)]
pub fn load_or_init_oauth_state(path: &Path, generate_code: impl FnOnce() -> String) -> PersistedOAuthState {
    if let Ok(cipher) = fs::read(path) {
        if let Ok(plain) = crate::agent_identity::dpapi(&cipher, DPAPI_CONTEXT, false) {
            if let Ok(mut parsed) = serde_json::from_slice::<PersistedOAuthState>(&plain) {
                let now = now_epoch_ms();
                parsed.tokens.retain(|t| t.expires_epoch_ms > now);
                if !parsed.approval_code.is_empty() {
                    return parsed;
                }
            }
        }
    }
    let fresh = PersistedOAuthState {
        approval_code: generate_code(),
        tokens: Vec::new(),
    };
    save_oauth_state(path, &fresh);
    fresh
}

#[cfg(not(windows))]
pub fn load_or_init_oauth_state(_path: &Path, generate_code: impl FnOnce() -> String) -> PersistedOAuthState {
    PersistedOAuthState {
        approval_code: generate_code(),
        tokens: Vec::new(),
    }
}

#[cfg(windows)]
pub fn save_oauth_state(path: &Path, state: &PersistedOAuthState) {
    let Ok(plain) = serde_json::to_vec(state) else {
        return;
    };
    let Ok(cipher) = crate::agent_identity::dpapi(&plain, DPAPI_CONTEXT, true) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(path, cipher.as_slice());
}

#[cfg(not(windows))]
pub fn save_oauth_state(_path: &Path, _state: &PersistedOAuthState) {}

pub fn instant_to_epoch_ms(expires: Instant) -> u64 {
    let remaining = expires.saturating_duration_since(Instant::now());
    now_epoch_ms().saturating_add(remaining.as_millis() as u64)
}

pub fn epoch_ms_to_instant(epoch_ms: u64) -> Option<Instant> {
    let now = now_epoch_ms();
    if epoch_ms <= now {
        return None;
    }
    Some(Instant::now() + Duration::from_millis(epoch_ms - now))
}

pub fn hydrate_tokens(persisted: &[PersistedToken]) -> HashMap<String, (String, Instant)> {
    let mut out = HashMap::new();
    for item in persisted {
        if let Some(exp) = epoch_ms_to_instant(item.expires_epoch_ms) {
            out.insert(item.token.clone(), (item.client_id.clone(), exp));
        }
    }
    out
}

pub fn valid_chatgpt_callback(value: &str) -> bool {
    let Some(rest) = value.strip_prefix("https://chatgpt.com/") else {
        return false;
    };
    if rest == "connector_platform_oauth_redirect" {
        return true;
    }
    if let Some(suffix) = rest.strip_prefix("connector/oauth/") {
        return !suffix.is_empty()
            && suffix.len() <= 180
            && suffix
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'));
    }
    false
}

pub fn load_clients(path: &Path, issuer: &str) -> HashMap<String, Vec<String>> {
    let mut out = HashMap::new();
    let Ok(raw) = fs::read_to_string(path) else {
        return out;
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return out;
    };
    let Some(entries) = json.get(issuer).and_then(|v| v.as_array()) else {
        return out;
    };
    for item in entries {
        let Some(cid) = item.get("client_id").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(uris) = item.get("redirect_uris").and_then(|v| v.as_array()) else {
            continue;
        };
        let parsed: Vec<String> = uris
            .iter()
            .filter_map(|u| u.as_str().map(str::to_owned))
            .collect();
        if !parsed.is_empty() && parsed.iter().all(|u| valid_chatgpt_callback(u)) {
            out.insert(cid.to_owned(), parsed);
        }
    }
    out
}

pub fn save_clients(path: &Path, issuer: &str, clients: &HashMap<String, Vec<String>>) {
    let mut root = fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .filter(|v| v.is_object())
        .unwrap_or_else(|| serde_json::json!({}));
    let list: Vec<serde_json::Value> = clients
        .iter()
        .map(|(cid, uris)| serde_json::json!({ "client_id": cid, "redirect_uris": uris }))
        .collect();
    root[issuer] = serde_json::Value::Array(list);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(
        path,
        serde_json::to_string_pretty(&root).unwrap_or_default(),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpapi_oauth_state_round_trips_and_prunes_expired_tokens() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("mcp-oauth-state.dpapi");
        let initial = load_or_init_oauth_state(&file, || "code-123".into());
        assert_eq!(initial.approval_code, "code-123");

        let updated = PersistedOAuthState {
            approval_code: "code-123".into(),
            tokens: vec![
                PersistedToken {
                    token: "expired".into(),
                    client_id: "c1".into(),
                    expires_epoch_ms: 1,
                },
                PersistedToken {
                    token: "live".into(),
                    client_id: "c2".into(),
                    expires_epoch_ms: now_epoch_ms() + 60_000,
                },
            ],
        };
        save_oauth_state(&file, &updated);

        let reloaded = load_or_init_oauth_state(&file, || "should-not-regen".into());
        assert_eq!(reloaded.approval_code, "code-123");
        assert_eq!(reloaded.tokens.len(), 1);
        assert_eq!(reloaded.tokens[0].token, "live");
    }
}
