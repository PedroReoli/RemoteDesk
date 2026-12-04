//! MCP endpoint with local Windows consent, session lease, and audit log.
use crate::{
    mcp_agent_session::AgentSessionManager,
    mcp_audit::{new_correlation_id, AuditEntry, AuditLog, AuditOutcome},
    mcp_oauth::{OAuthPrincipal, WebAccess, METADATA_PATH},
    mcp_tool_dispatch::dispatch_tool_call,
    mcp_tool_schemas::{all_tools, readiness_summary},
};
use axum::{
    extract::{DefaultBodyLimit, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand_core::{OsRng, RngCore};
use ring::hmac;
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    net::Ipv4Addr,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::{Duration, Instant},
};
use zeroize::Zeroize;

const LIFETIME: Duration = Duration::from_secs(30 * 60);
const INFINITE_LIFETIME: Duration = Duration::from_secs(365 * 24 * 3600);
const VERSIONS: &[&str] = &["2025-11-25", "2025-06-18", "2025-03-26"];
const PAIRING_HEADER: &str = "x-remotedesk-pairing";
const PAIRING_LABEL: &[u8] = b"RemoteDesk MCP pairing v1";

#[derive(Default)]
pub struct LocalMcp {
    inner: Mutex<Option<Endpoint>>,
    consent_ui: Option<Arc<crate::mcp_consent_ui::ConsentPromptManager>>,
    custom_duration_minutes: Mutex<Option<Option<u64>>>,
    overlay: crate::mcp_aura_overlay::AuraOverlayHandle,
    pub(crate) hotkeys: crate::mcp_hotkeys::HotkeyController,
    pub(crate) diagnostics: Arc<crate::mcp_diagnostics::Diagnostics>,
}

impl LocalMcp {
    pub fn with_consent_ui(consent_ui: Arc<crate::mcp_consent_ui::ConsentPromptManager>) -> Self {
        Self {
            inner: Mutex::new(None),
            consent_ui: Some(consent_ui),
            custom_duration_minutes: Mutex::new(None),
            overlay: crate::mcp_aura_overlay::AuraOverlayHandle::start(),
            hotkeys: crate::mcp_hotkeys::HotkeyController::start(),
            diagnostics: Arc::new(crate::mcp_diagnostics::Diagnostics::for_current_user()),
        }
    }

    pub fn current_duration(&self) -> (Duration, bool) {
        match self.custom_duration_minutes.lock().ok().and_then(|g| *g) {
            Some(None) => (INFINITE_LIFETIME, true),
            Some(Some(mins)) => (Duration::from_secs(mins.max(1) * 60), false),
            None => (LIFETIME, false),
        }
    }
    pub fn set_duration_minutes(&self, minutes: Option<u64>) -> Result<Option<crate::mcp_agent_session::AgentSessionSnapshot>, String> {
        if let Ok(mut guard) = self.custom_duration_minutes.lock() { *guard = Some(minutes); }
        let (dur, infinite) = self.current_duration();
        let new_expires = Instant::now() + dur;
        let Some((session, _)) = self.active_session() else { return Ok(None); };
        if let Ok(current) = self.inner.lock() {
            if let Some(ep) = current.as_ref().filter(|v| v.state.valid()) {
                ep.state.infinite.store(infinite, Ordering::Release);
                let _ = ep.state.deadline_tx.send(if infinite { None } else { Some(new_expires) });
            }
        }
        Ok(Some(session.set_duration_state(new_expires, infinite)?))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PairingStatus {
    Off,
    Waiting,
    Paired,
}

struct Endpoint {
    pairing: PairingConfig,
    state: Arc<Access>,
    task: tokio::task::JoinHandle<()>,
    builtin_web: Option<crate::mcp_builtin_oauth::BuiltinWebTunnel>,
    #[cfg(windows)]
    tunnel: Option<crate::mcp_tunnel::Tunnel>,
}

#[derive(Clone, Serialize)]
pub struct PairingConfig {
    pub(crate) url: String,
    key: String,
}

impl Drop for PairingConfig {
    fn drop(&mut self) {
        self.key.zeroize();
    }
}

struct Access {
    host: String,
    web: Option<WebAccess>,
    key: hmac::Key,
    infinite: AtomicBool,
    deadline_tx: tokio::sync::watch::Sender<Option<Instant>>,
    stopped: AtomicBool,
    initialized: OnceLock<Option<OAuthPrincipal>>,
    session: Arc<AgentSessionManager>,
    audit: Arc<AuditLog>,
}

impl Drop for Endpoint {
    fn drop(&mut self) {
        self.state.stopped.store(true, Ordering::Release);
        self.state.session.revoke();
        self.task.abort();
    }
}

impl Endpoint {
    fn status(&self) -> PairingStatus {
        if !self.state.valid() {
            PairingStatus::Off
        } else if self.state.initialized.get().is_some() {
            PairingStatus::Paired
        } else {
            PairingStatus::Waiting
        }
    }
}

impl Access {
    fn valid(&self) -> bool {
        if self.stopped.load(Ordering::Acquire) {
            return false;
        }
        self.infinite.load(Ordering::Acquire)
            || self.deadline_tx.borrow().is_none_or(|exp| Instant::now() < exp)
    }

    fn current_expires(&self) -> Instant {
        self.deadline_tx
            .borrow()
            .unwrap_or_else(|| Instant::now() + INFINITE_LIFETIME)
    }
}

impl LocalMcp {
    fn start(&self) -> Result<PairingStatus, &'static str> {
        self.start_on(None)
    }

    fn start_on(&self, web: Option<WebAccess>) -> Result<PairingStatus, &'static str> {
        let mut current = self.inner.lock().map_err(|_| "Pareamento indisponível.")?;
        if let Some(endpoint) = current.as_ref() {
            let status = endpoint.status();
            if status != PairingStatus::Off {
                if endpoint.state.web.is_some() != web.is_some() {
                    return Err("Encerre a conexão atual antes de trocar de modo.");
                }
                return Ok(status);
            }
        }
        let mut token = [0; 32];
        OsRng
            .try_fill_bytes(&mut token)
            .map_err(|_| "Não foi possível gerar um endereço privado.")?;
        let key = hmac::Key::new(hmac::HMAC_SHA256, &token);
        token.zeroize();
        let port = web.as_ref().map_or(0, |config| config.port);
        let listener = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port))
            .and_then(|listener| {
                listener.set_nonblocking(true)?;
                Ok(listener)
            })
            .and_then(tokio::net::TcpListener::from_std)
            .map_err(|_| "Não foi possível abrir o servidor MCP local.")?;
        let host = listener
            .local_addr()
            .map_err(|_| "Endereço MCP indisponível.")?
            .to_string();
        let pairing = PairingConfig {
            url: format!("http://{host}/mcp"),
            key: URL_SAFE_NO_PAD.encode(hmac::sign(&key, PAIRING_LABEL).as_ref()),
        };
        let session = Arc::new(AgentSessionManager::default());
        session.set_consent_ui(self.consent_ui.clone());
        session.attach_overlay(self.overlay.clone());
        self.hotkeys.bind_session(Some(session.clone()));
        let (dur, infinite) = self.current_duration();
        let expires = Instant::now() + dur;
        let mode = if web.is_some() { "oauth" } else { "local" };
        session.start_or_update_client(
            mode,
            expires,
            None,
            None,
            Some("Aguardando cliente MCP".to_owned()),
            None,
        );
        let _ = session.set_duration_state(expires, infinite);
        let (deadline_tx, deadline_rx) =
            tokio::sync::watch::channel(if infinite { None } else { Some(expires) });
        let state = Arc::new(Access {
            host,
            web,
            key,
            infinite: AtomicBool::new(infinite),
            deadline_tx,
            stopped: AtomicBool::new(false),
            initialized: OnceLock::new(),
            session,
            audit: Arc::new(AuditLog::with_diagnostics(self.diagnostics.clone())),
        });
        let app = Router::new().route("/mcp", post(rpc));
        let app = if state.web.is_some() {
            app.route("/mcp", get(web_probe))
                .route(METADATA_PATH, get(web_metadata))
        } else {
            app
        };
        let app = app
            .layer(DefaultBodyLimit::max(256 * 1024))
            .with_state(state.clone());
        let task = tokio::spawn({
            let state = state.clone();
            async move {
                tokio::select! {
                    _ = axum::serve(listener, app) => {}
                    _ = crate::mcp_control_state::wait_for_deadline(deadline_rx) => {}
                }
                state.stopped.store(true, Ordering::Release);
                state.session.revoke();
            }
        });
        *current = Some(Endpoint {
            pairing,
            state,
            task,
            builtin_web: None,
            #[cfg(windows)]
            tunnel: None,
        });
        Ok(PairingStatus::Waiting)
    }

    fn status(&self) -> PairingStatus {
        self.inner
            .lock()
            .ok()
            .and_then(|current| current.as_ref().map(Endpoint::status))
            .unwrap_or(PairingStatus::Off)
    }

    pub(crate) fn pairing(&self) -> Option<PairingConfig> {
        let current = self.inner.lock().ok()?;
        let endpoint = current.as_ref()?;
        (endpoint.state.valid() && endpoint.state.web.is_none()).then(|| endpoint.pairing.clone())
    }

    pub fn stop(&self) {
        self.inner
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .take();
    }

    pub(crate) fn active_session(&self) -> Option<(Arc<AgentSessionManager>, String)> {
        self.session_for_ui(false)
    }
    pub(crate) fn session_for_ui(&self, require_client: bool) -> Option<(Arc<AgentSessionManager>, String)> {
        let current = self.inner.lock().ok()?;
        let endpoint = current.as_ref().filter(|value| value.state.valid())?;
        if require_client && endpoint.status() != PairingStatus::Paired { return None; }
        let label = endpoint.state.session.identity_label();
        Some((endpoint.state.session.clone(), label))
    }

    pub(crate) fn audit_entries(&self) -> Vec<AuditEntry> {
        let Ok(current) = self.inner.lock() else {
            return Vec::new();
        };
        current
            .as_ref()
            .map(|endpoint| endpoint.state.audit.list())
            .unwrap_or_default()
    }

    pub(crate) fn clear_audit(&self) {
        if let Ok(current) = self.inner.lock() {
            if let Some(endpoint) = current.as_ref() {
                endpoint.state.audit.clear();
            }
        }
    }
}

#[cfg(windows)]
#[derive(Serialize)]
pub struct TunnelStatus {
    id: String,
    running: bool,
}

#[cfg(windows)]
#[tauri::command]
pub async fn mcp_tunnel_start(
    state: tauri::State<'_, LocalMcp>,
    id: String,
    api_key: String,
) -> Result<(), &'static str> {
    let api_key = zeroize::Zeroizing::new(api_key);
    state.start()?;
    let mut current = state.inner.lock().map_err(|_| "Pareamento indisponível.")?;
    let endpoint = current
        .as_mut()
        .filter(|value| value.state.valid())
        .ok_or("O servidor local foi encerrado.")?;
    if endpoint
        .tunnel
        .as_ref()
        .is_some_and(|value| value.running())
    {
        return Err("Encerre o pareamento atual antes de iniciar outro túnel.");
    }
    endpoint.tunnel = Some(crate::mcp_tunnel::Tunnel::launch(
        id.trim(),
        api_key.trim(),
        &endpoint.pairing.url,
        &endpoint.pairing.key,
        endpoint.state.current_expires(),
    )?);
    Ok(())
}

#[cfg(windows)]
#[tauri::command]
pub async fn mcp_tunnel_status(state: tauri::State<'_, LocalMcp>) -> Result<Option<TunnelStatus>, ()> {
    let Ok(current) = state.inner.lock() else { return Ok(None); };
    let Some(endpoint) = current.as_ref().filter(|value| value.state.valid()) else { return Ok(None); };
    let Some(tunnel) = endpoint.tunnel.as_ref() else { return Ok(None); };
    Ok(Some(TunnelStatus {
        id: tunnel.id.clone(),
        running: tunnel.running(),
    }))
}

#[tauri::command]
pub async fn mcp_local_start(
    state: tauri::State<'_, LocalMcp>,
) -> Result<PairingStatus, &'static str> {
    state.start()
}

#[tauri::command]
pub async fn mcp_pc_start(
    state: tauri::State<'_, LocalMcp>,
) -> Result<PairingStatus, &'static str> {
    if let Some(web) = WebAccess::configured()? {
        return state.start_on(Some(web));
    }
    let (dur, _) = state.current_duration();
    let expires = Instant::now() + dur;
    if let Some((web, builtin)) = crate::mcp_builtin_oauth::start_builtin_if_available(expires)? {
        let status = state.start_on(Some(web))?;
        if let Ok(mut current) = state.inner.lock() {
            if let Some(endpoint) = current.as_mut() {
                endpoint.builtin_web = Some(builtin);
            }
        }
        return Ok(status);
    }
    state.start_on(None)
}

#[tauri::command]
pub async fn mcp_pc_web_url(state: tauri::State<'_, LocalMcp>) -> Result<Option<String>, ()> {
    let Ok(current) = state.inner.lock() else { return Ok(None); };
    let Some(endpoint) = current.as_ref().filter(|value| value.state.valid()) else { return Ok(None); };
    Ok(endpoint.state.web.as_ref().map(|w| w.url.as_str().to_owned()))
}

fn pilot_approval_code(state: &LocalMcp) -> Option<String> {
    let current = state.inner.lock().ok()?;
    let endpoint = current.as_ref().filter(|endpoint| endpoint.state.valid())?;
    if let Some(builtin) = &endpoint.builtin_web {
        if Instant::now() < builtin.expires {
            return Some(builtin.approval_code.as_str().to_owned());
        }
    }
    let web = endpoint.state.web.as_ref()?;
    let public_url = std::env::var("REMOTEDESK_MCP_PUBLIC_URL").ok()?;
    let expires: u128 = std::env::var("REMOTEDESK_MCP_PILOT_DEADLINE_MS")
        .ok()?
        .parse()
        .ok()?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?;
    if web.url.as_str() != public_url || now.as_millis() >= expires {
        return None;
    }
    let code = std::env::var("REMOTEDESK_MCP_PILOT_APPROVAL_CODE").ok()?;
    (code.len() == 43
        && code
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_".contains(&byte)))
    .then_some(code)
}

#[tauri::command]
pub async fn mcp_pc_approval_available(state: tauri::State<'_, LocalMcp>) -> Result<bool, ()> {
    Ok(pilot_approval_code(&state).is_some())
}

#[tauri::command]
pub fn mcp_pc_approval_code(state: tauri::State<'_, LocalMcp>) -> Option<String> {
    pilot_approval_code(&state)
}

#[tauri::command]
pub async fn mcp_local_status(state: tauri::State<'_, LocalMcp>) -> Result<PairingStatus, ()> {
    Ok(state.status())
}

#[tauri::command]
pub fn mcp_local_config(state: tauri::State<'_, LocalMcp>) -> Option<PairingConfig> {
    state.pairing()
}

#[tauri::command]
pub async fn mcp_local_stop(state: tauri::State<'_, LocalMcp>) -> Result<(), ()> {
    state.stop();
    Ok(())
}

async fn rpc(
    State(access): State<Arc<Access>>,
    headers: HeaderMap,
    Json(request): Json<Value>,
) -> Response {
    if let Err(status) = validate_request(&access, &headers) {
        return status.into_response();
    }
    let auth_started = Instant::now();
    let principal: Option<OAuthPrincipal> = if let Some(web) = &access.web {
        let Some(p) = web.authorizes(&headers).await else {
            return web.challenge();
        };
        if !access.valid() {
            return StatusCode::GONE.into_response();
        }
        Some(p)
    } else {
        let key = headers
            .get(PAIRING_HEADER)
            .filter(|value| value.len() == 43)
            .and_then(|value| URL_SAFE_NO_PAD.decode(value.as_bytes()).ok());
        if !key.is_some_and(|key| hmac::verify(&access.key, PAIRING_LABEL, &key).is_ok()) {
            return StatusCode::UNAUTHORIZED.into_response();
        }
        None
    };
    let authorization_ms = auth_started.elapsed().as_millis() as u64;
    let method = request["method"].as_str().unwrap_or_default();
    let id = request.get("id");
    if request["jsonrpc"] != "2.0"
        || method.is_empty()
        || id.is_some_and(|id| !id.is_string() && !id.is_number())
    {
        return rpc_result(&Value::Null, Err((-32600, "Invalid request")));
    }
    let Some(id) = id else {
        return StatusCode::ACCEPTED.into_response();
    };
    let result = match method {
        "initialize" => {
            let version = request["params"]["protocolVersion"]
                .as_str()
                .filter(|version| VERSIONS.contains(version))
                .unwrap_or(VERSIONS[0]);
            let client_name = request["params"]["clientInfo"]["name"]
                .as_str()
                .map(str::to_owned);
            let client_version = request["params"]["clientInfo"]["version"]
                .as_str()
                .map(str::to_owned);
            let mode = if access.web.is_some() { "oauth" } else { "local" };
            let bound = access.initialized.get_or_init(|| {
                access.session.start_or_update_client(mode, access.current_expires(),
                    principal.as_ref().map(|p| p.subject.clone()),
                    principal.as_ref().and_then(|p| p.client_id.clone()), client_name, client_version);
                principal.clone()
            });
            if bound != &principal { return rpc_result(id, Err((-32001, "O cliente OAuth mudou. Reinicie o MCP no RemoteDesk para autorizar o outro cliente."))); }
            let corr = new_correlation_id();
            let identity = access.session.identity_label();
            access.audit.record(
                &corr,
                "initialize",
                AuditOutcome::Succeeded,
                &identity,
                &format!("protocol={version}"),
            );
            Ok(json!({
                "protocolVersion": version,
                "capabilities": { "tools": { "listChanged": false } },
                "serverInfo": { "name": "remotedesk", "version": env!("CARGO_PKG_VERSION") },
                "instructions": "As ferramentas operacionais aparecem no catálogo para clientes autenticados, mas exigem autorização local explícita na aba Agentes do Domus RemoteDesk antes da execução. Para várias teclas na mesma janela já confirmada, prefira remotedesk_press_keys em uma chamada."
            }))
        }
        "ping" => Ok(json!({})),
        _ if access.initialized.get().is_none() => Err((-32000, "Initialize first")),
        _ if access.initialized.get() != Some(&principal) => Err((-32001, "O cliente OAuth mudou. Reinicie o MCP no RemoteDesk para autorizar o outro cliente.")),
        "tools/list" => {
            let tools = all_tools();
            let summary = readiness_summary(access.session.snapshot().as_ref());
            let corr = new_correlation_id();
            let identity = access.session.identity_label();
            access.audit.record(
                &corr,
                "tools/list",
                AuditOutcome::Succeeded,
                &identity,
                &format!("announced={} ready={}", tools.len(), summary["ready"]),
            );
            Ok(json!({ "tools": tools }))
        }
        "tools/call" => {
            let tool_name = request["params"]["name"].as_str().unwrap_or_default();
            let args = request["params"]["arguments"].clone();
            let args = if args.is_null() { json!({}) } else { args };
            dispatch_tool_call(&access.session, &access.audit, tool_name, args, authorization_ms).await
        }
        _ => Err((-32601, "Method not found")),
    };
    rpc_result(id, result)
}

fn validate_request(access: &Access, headers: &HeaderMap) -> Result<(), StatusCode> {
    if !access.valid() {
        return Err(StatusCode::GONE);
    }
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    if headers.contains_key(header::ORIGIN) || host != Some(access.host.as_str()) {
        return Err(StatusCode::FORBIDDEN);
    }
    Ok(())
}

async fn web_probe(State(access): State<Arc<Access>>, headers: HeaderMap) -> Response {
    if let Err(status) = validate_request(&access, &headers) {
        return status.into_response();
    }
    if let Some(web) = &access.web {
        if web.authorizes(&headers).await.is_none() {
            return web.challenge();
        }
    }
    StatusCode::METHOD_NOT_ALLOWED.into_response()
}

async fn web_metadata(State(access): State<Arc<Access>>, headers: HeaderMap) -> Response {
    if let Err(status) = validate_request(&access, &headers) {
        return status.into_response();
    }
    access.web.as_ref().map_or_else(
        || StatusCode::NOT_FOUND.into_response(),
        WebAccess::metadata,
    )
}

fn rpc_result(id: &Value, result: Result<Value, (i32, &str)>) -> Response {
    let body = match result {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err((code, message)) => json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": { "code": code, "message": message }
        }),
    };
    ([(header::CACHE_CONTROL, "no-store")], Json(body)).into_response()
}

#[cfg(test)]
#[path = "mcp_agent_tests.rs"]
mod mcp_agent_tests;

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn web_mode_advertises_oauth_and_rejects_loopback_key() {
        let server = LocalMcp::default();
        assert_eq!(
            server.start_on(Some(WebAccess::fixture())),
            Ok(PairingStatus::Waiting)
        );
        assert!(server.pairing().is_none());
        assert!(server.start().is_err());
        let (url, key) = {
            let current = server.inner.lock().unwrap();
            let endpoint = current.as_ref().unwrap();
            (endpoint.pairing.url.clone(), endpoint.pairing.key.clone())
        };
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let metadata = reqwest::Url::parse(&url)
            .unwrap()
            .join(METADATA_PATH)
            .unwrap();
        let metadata = client
            .get(metadata)
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap();
        assert_eq!(metadata["resource"], "https://desk.example.invalid/mcp");
        assert_eq!(
            metadata["authorization_servers"][0],
            "https://auth.example.invalid"
        );
        let response = client
            .post(url)
            .header(PAIRING_HEADER, key)
            .json(&json!({"jsonrpc":"2.0","id":1,"method":"initialize"}))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        assert!(response.headers()[header::WWW_AUTHENTICATE]
            .to_str()
            .unwrap()
            .contains(METADATA_PATH));
    }

    #[tokio::test]
    async fn endpoint_discovers_only_diagnostics_and_revokes_access() {
        let server = LocalMcp::default();
        assert_eq!(server.start(), Ok(PairingStatus::Waiting));
        let pairing = server.pairing().unwrap();
        let url = &pairing.url;
        let client = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap();
        let call = |method, params| {
            client
                .post(url)
                .header(PAIRING_HEADER, pairing.key.as_str())
                .json(&json!({
                    "jsonrpc": "2.0", "id": 1, "method": method, "params": params,
                }))
        };
        let list = || call("tools/list", json!({}));
        let read = || call("tools/call", json!({ "name": "remotedesk_status" }));
        assert_eq!(
            client
                .post(url)
                .json(&json!({}))
                .send()
                .await
                .unwrap()
                .status(),
            StatusCode::UNAUTHORIZED
        );
        assert_eq!(
            list()
                .header(header::ORIGIN, "https://example.invalid")
                .send()
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            list()
                .header(header::HOST, "example.invalid")
                .send()
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            client
                .post(format!("{url}x"))
                .send()
                .await
                .unwrap()
                .status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            list().send().await.unwrap().json::<Value>().await.unwrap()["error"]["code"],
            -32000
        );
        let initialize = call("initialize", json!({ "protocolVersion": VERSIONS[0] }));
        assert_eq!(
            initialize
                .send()
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap()["result"]["protocolVersion"],
            VERSIONS[0]
        );
        assert_eq!(server.status(), PairingStatus::Paired);
        let tools = list().send().await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(tools["result"]["tools"].as_array().unwrap().len(), 42);
        assert_eq!(tools["result"]["tools"][0]["name"], "remotedesk_status");
        assert_eq!(server.status(), PairingStatus::Paired);
        let response = read().send().await.unwrap();
        assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
        assert!(
            response.json::<Value>().await.unwrap()["result"]["content"][0]["text"]
                .as_str()
                .unwrap()
                .contains(env!("CARGO_PKG_VERSION"))
        );
        server.stop();
        assert_eq!(server.status(), PairingStatus::Off);
        assert!(server.pairing().is_none());
        if let Ok(response) = read().send().await {
            assert_eq!(response.status(), StatusCode::GONE);
        }
        assert_eq!(server.start(), Ok(PairingStatus::Waiting));
        assert!(server.pairing().unwrap().key != pairing.key);
    }
}
