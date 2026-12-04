//! MCP endpoint with local Windows consent, session lease, and audit log.
use crate::{
    mcp_agent_session::AgentSessionManager,
    mcp_audit::{new_correlation_id, AuditEntry, AuditLog, AuditOutcome},
    mcp_oauth::{OAuthPrincipal, WebAccess, METADATA_PATH},
    mcp_resume::{ResumeStore, SavedGrant},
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
    stop_on_window_close: AtomicBool,
    resume_store: Option<ResumeStore>,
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
            stop_on_window_close: AtomicBool::new(false),
            resume_store: ResumeStore::for_current_user(),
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
    initialize_gate: Mutex<()>,
    resume_store: Option<ResumeStore>,
    remembered_monitors: Mutex<Option<Vec<crate::native_lease::MonitorStamp>>>,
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
        let (duration, infinite) = self.current_duration();
        let expires = Instant::now() + duration;
        let (deadline_tx, _) = tokio::sync::watch::channel((!infinite).then_some(expires));
        self.start_on_until(web, expires, deadline_tx)
    }

    fn start_on_until(
        &self,
        web: Option<WebAccess>,
        expires: Instant,
        deadline_tx: tokio::sync::watch::Sender<Option<Instant>>,
    ) -> Result<PairingStatus, &'static str> {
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
        let infinite = deadline_tx.borrow().is_none();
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
        let deadline_rx = deadline_tx.subscribe();
        let state = Arc::new(Access {
            host,
            web,
            key,
            infinite: AtomicBool::new(infinite),
            deadline_tx,
            stopped: AtomicBool::new(false),
            initialized: OnceLock::new(),
            initialize_gate: Mutex::new(()),
            resume_store: self.resume_store.clone(),
            remembered_monitors: Mutex::new(None),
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

    pub(crate) fn status(&self) -> PairingStatus {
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

    pub(crate) fn remember_authorization(&self, session: &Arc<AgentSessionManager>, enabled: Option<bool>, approved_stamps: Vec<crate::native_lease::MonitorStamp>) -> Result<(), String> {
        let current = self.inner.lock().map_err(|_| "Pareamento indisponível.")?;
        let endpoint = current.as_ref().filter(|e| Arc::ptr_eq(&e.state.session, session) && e.state.valid())
            .ok_or("O cliente MCP mudou. Autorize novamente.")?;
        let state = &endpoint.state;
        let mut remembered = state.remembered_monitors.lock().map_err(|_| "Pareamento indisponível.")?;
        let enabled = enabled.unwrap_or(remembered.is_some());
        if enabled && (self.resume_store.is_none() || state.web.as_ref().zip(state.initialized.get().and_then(Option::as_ref))
            .and_then(|(web, principal)| web.resume_client(principal)).is_none()) {
            return Err("Guardar a autorização exige um cliente OAuth com identidade estável.".into());
        }
        *remembered = enabled.then_some(approved_stamps);
        Ok(())
    }

    pub(crate) fn forget_resume(&self) -> Result<(), &'static str> {
        let current = self.inner.lock().map_err(|_| "Pareamento indisponível.")?;
        let _gate = current.as_ref().map(|e| e.state.initialize_gate.lock()).transpose()
            .map_err(|_| "Pareamento indisponível.")?;
        if let Some(endpoint) = current.as_ref() {
            *endpoint.state.remembered_monitors.lock().map_err(|_| "Pareamento indisponível.")? = None;
        }
        self.resume_store.as_ref().map_or(Ok(()), ResumeStore::clear)
    }

    pub(crate) fn stop_for_exit(&self) -> Result<(), &'static str> {
        let mut current = self.inner.lock().map_err(|_| "Pareamento indisponível.")?;
        let Some(endpoint) = current.take() else { return Ok(()); };
        let state = &endpoint.state;
        let _gate = state.initialize_gate.lock().map_err(|_| "Pareamento indisponível.")?;
        if !state.valid() { return Ok(()); }
        state.stopped.store(true, Ordering::Release);
        let monitors = state.remembered_monitors.lock().map_err(|_| "Pareamento indisponível.")?.take();
        if let Some(monitors) = monitors {
            let client = state.web.as_ref().zip(state.initialized.get().and_then(Option::as_ref))
                .and_then(|(web, principal)| web.resume_client(principal));
            if let Some((client, store)) = client.zip(self.resume_store.as_ref()) {
                if let Some(grant) = SavedGrant::from_session(&state.session, client, &monitors) {
                    store.save(&grant)?;
                }
            }
        }
        Ok(())
    }

    pub(crate) fn on_main_window_close(&self) {
        if self.stop_on_window_close.load(Ordering::Acquire) {
            self.stop();
        }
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
    let (dur, infinite) = state.current_duration();
    let expires = Instant::now() + dur;
    let (deadline_tx, deadline_rx) = tokio::sync::watch::channel((!infinite).then_some(expires));
    if let Some((web, builtin)) = crate::mcp_builtin_oauth::start_builtin_if_available(deadline_rx)? {
        let status = state.start_on_until(Some(web), expires, deadline_tx)?;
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
        return Some(builtin.approval_code.as_str().to_owned());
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
pub async fn mcp_local_status(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalMcp>,
) -> Result<PairingStatus, ()> {
    let status = state.status();
    crate::safety_tray::update_mcp_status(&app, status);
    Ok(status)
}

#[tauri::command]
pub fn mcp_set_keep_in_tray(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, LocalMcp>,
    enabled: bool,
) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err("Ajuste a continuidade do MCP na janela principal.");
    }
    state.stop_on_window_close.store(!enabled, Ordering::Release);
    Ok(())
}

#[tauri::command]
pub fn mcp_local_config(state: tauri::State<'_, LocalMcp>) -> Option<PairingConfig> {
    state.pairing()
}

#[tauri::command]
pub async fn mcp_local_stop(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalMcp>,
) -> Result<(), &'static str> {
    let forgotten = state.forget_resume();
    state.stop();
    crate::safety_tray::update_mcp_status(&app, PairingStatus::Off);
    forgotten
}

#[tauri::command]
pub fn mcp_forget_resume(window: tauri::WebviewWindow, state: tauri::State<'_, LocalMcp>) -> Result<(), &'static str> {
    if window.label() != "main" { return Err("Abra a aba Agentes para revogar a autorização guardada."); }
    state.forget_resume()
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
            let gate = access.initialize_gate.lock();
            let Ok(_gate) = gate else { return rpc_result(id, Err((-32000, "Pareamento indisponível."))); };
            if !access.valid() { return StatusCode::GONE.into_response(); }
            if access.initialized.get().is_none() {
                let mut saved = None;
                if let Some((web, store)) = access.web.as_ref().zip(access.resume_store.as_ref()) {
                    let owner = principal.as_ref().and_then(|value| web.resume_client(value));
                    saved = match store.take_for(owner.as_ref()) {
                        Ok(grant) => grant,
                        Err(error) => return rpc_result(id, Err((-32001, error))),
                    };
                }
                access.session.start_or_update_client(mode, access.current_expires(),
                    principal.as_ref().map(|p| p.subject.clone()),
                    principal.as_ref().and_then(|p| p.client_id.clone()), client_name, client_version);
                if let Some((grant, expires)) = saved.and_then(|grant| grant.expires().map(|expires| (grant, expires))) {
                    let expires = expires.min(access.current_expires());
                    if let Ok(monitors) = grant.restore(&access.session, expires) {
                        access.infinite.store(false, Ordering::Release);
                        let _ = access.deadline_tx.send(Some(expires));
                        if let Ok(mut saved) = access.remembered_monitors.lock() { *saved = Some(monitors); }
                    }
                }
                let _ = access.initialized.set(principal.clone());
            }
            if access.initialized.get() != Some(&principal) { return rpc_result(id, Err((-32001, "O cliente OAuth mudou. Reinicie o MCP no RemoteDesk para autorizar o outro cliente."))); }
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
#[path = "mcp_local_tests.rs"]
mod tests;
