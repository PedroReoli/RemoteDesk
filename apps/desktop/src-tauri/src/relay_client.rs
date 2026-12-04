use crate::{
    agent_pairing::{self, PairingState},
    host_consent::{ConsentState, Request},
    relay_wire::{self, Signal, WireConfig, WireEvent},
};
use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager, State};
use tokio::sync::{mpsc, watch};
use zeroize::Zeroizing;

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RelayStatus {
    pub state: String,
    pub role: String,
    pub request_id: String,
    pub device_id: String,
    pub operator_id: String,
    pub scope: String,
    pub host: String,
    pub port: u16,
    pub received: u64,
    pub last_kind: String,
    pub message: String,
    pub generation: u64,
    pub cipher_ready: bool,
    pub live: bool,
    pub native_active: bool,
    pub view_open: bool,
    pub control_paused: bool,
    pub control_pause_confirmed: bool,
    pub remaining_ms: u64,
    pub remote_display: Option<u32>,
    pub native_error: Option<String>,
    pub sent_frames: u64,
    pub dropped_frames: u64,
    pub sent_bytes: u64,
}
struct Active {
    status: RelayStatus,
    generation: u64,
    stop: watch::Sender<bool>,
    outgoing: mpsc::Sender<Signal>,
    native: Arc<crate::native_session::NativeSession>,
    input_sequence: u64,
}
#[derive(Clone, Default)]
pub struct RelayState {
    active: Arc<Mutex<Option<Active>>>,
    generation: Arc<AtomicU64>,
}
impl RelayState {
    #[cfg(windows)]
    pub(crate) fn while_idle_for_update<T>(
        &self,
        install: impl FnOnce() -> Result<T, String>,
    ) -> Result<T, String> {
        let active = self
            .active
            .lock()
            .map_err(|_| "Estado da sessão indisponível.")?;
        if active.as_ref().is_some_and(|a| {
            !a.native.io_idle() || !matches!(a.status.state.as_str(), "closed" | "error")
        }) {
            return Err("Encerre a sessão de suporte antes de atualizar.".into());
        }
        install()
    }

    pub(crate) fn io_idle(&self) -> bool {
        self.active
            .lock()
            .is_ok_and(|state| state.as_ref().is_none_or(|a| a.native.io_idle()))
    }
    pub(crate) fn shutdown_timeout(&self) {
        if let Ok(state) = self.active.lock() {
            if let Some(a) = state.as_ref() {
                a.native.shutdown_timeout();
            }
        }
    }
    pub(crate) fn stop_for_request(&self, id: Option<&str>) {
        if let Ok(mut state) = self.active.lock() {
            if let Some(active) = state.as_mut().filter(|a| {
                !matches!(a.status.state.as_str(), "closed" | "error")
                    && id.is_none_or(|id| id == a.status.request_id)
            }) {
                let _ = active.stop.send(true);
                active.native.stop();
                active.status.state = "closing".into();
                active.status.message =
                    "Fechamento local solicitado; captura/controle bloqueados.".into();
            }
        }
    }
    pub(crate) fn selected(
        &self,
        request: &str,
        generation: u64,
    ) -> Result<Arc<crate::native_session::NativeSession>, String> {
        let state = self.active.lock().map_err(|_| "Estado indisponível.")?;
        let a = state
            .as_ref()
            .filter(|a| {
                a.status.request_id == request
                    && a.generation == generation
                    && a.status.state == "ready"
            })
            .ok_or("Conexão/pedido mudou ou está encerrado.")?;
        Ok(a.native.clone())
    }
    pub(crate) fn stop_selected(&self, request: &str, generation: u64) -> Result<(), String> {
        let mut state = self.active.lock().map_err(|_| "Estado indisponível.")?;
        if let Some(a) = state.as_mut().filter(|a| {
            a.status.request_id == request
                && a.generation == generation
                && !matches!(a.status.state.as_str(), "closing" | "closed" | "error")
        }) {
            let _ = a.stop.send(true);
            a.native.stop();
            a.status.state = "closing".into();
            a.status.message = "Fechamento local solicitado; captura/controle bloqueados.".into();
        }
        Ok(())
    }
    pub(crate) fn send_input(
        &self,
        request: &str,
        generation: u64,
        mut event: serde_json::Value,
    ) -> Result<(), String> {
        let mut state = self.active.lock().map_err(|_| "Estado indisponível.")?;
        let a = state
            .as_mut()
            .filter(|a| {
                a.status.request_id == request
                    && a.generation == generation
                    && a.status.state == "ready"
            })
            .ok_or("Conexão mudou.")?;
        if a.status.scope != "CONTROL" || !a.native.viewing() || !a.native.lease.channel_fresh() {
            return Err("Entrada não autorizada ou tela sem vínculo vivo.".into());
        }
        if a.native.lease.control_paused() {
            return Ok(());
        }
        let object = event.as_object_mut().ok_or("Entrada inválida.")?;
        if object.contains_key("type") || object.contains_key("seq") {
            return Err("Sequência e tipo são definidos no processo nativo.".into());
        }
        object.insert("type".into(), serde_json::json!("input"));
        object.insert("seq".into(), serde_json::json!(0));
        crate::session_input::InputDecoder::default().parse(&event.to_string(), "CONTROL")?;
        let permit = a
            .outgoing
            .try_reserve()
            .map_err(|_| "Fila de entrada cheia; feche o canal se persistir.")?;
        event["seq"] = serde_json::json!(a.input_sequence);
        permit.send(Signal {
            kind: crate::encrypted_session::INTERNAL_DATA_KIND.into(),
            payload: event.to_string(),
        });
        a.input_sequence = a
            .input_sequence
            .checked_add(1)
            .ok_or("Sequência esgotada.")?;
        Ok(())
    }
    pub(crate) fn status(&self) -> Result<RelayStatus, String> {
        Ok(self
            .active
            .lock()
            .map_err(|_| "Estado de relay indisponível.")?
            .as_ref()
            .map(|a| {
                let mut s = a.status.clone();
                s.cipher_ready = a.native.lease.cipher_confirmed();
                s.live = a.native.lease.channel_fresh();
                s.native_active = a.native.running();
                s.view_open = a.native.viewing();
                s.control_paused = a.native.lease.control_paused();
                s.control_pause_confirmed =
                    a.native.pause_confirmed() || (s.role == "operator" && s.control_paused);
                s.remaining_ms = a.native.lease.remaining_ms();
                s.remote_display = a.native.remote_display();
                s.native_error = a.native.error();
                let metrics = a.native.transfer_metrics();
                s.sent_frames = metrics.sent_frames;
                s.dropped_frames = metrics.dropped_frames;
                s.sent_bytes = metrics.sent_bytes;
                s
            })
            .unwrap_or_else(|| RelayStatus {
                state: "closed".into(),
                message: "Relay não conectado; mídia e controle bloqueados.".into(),
                ..Default::default()
            }))
    }
}
fn request_deadline(request: &Request) -> Result<Instant, String> {
    let time = time::OffsetDateTime::parse(
        &request.expires_at,
        &time::format_description::well_known::Rfc3339,
    )
    .map_err(|_| "Prazo inválido.")?;
    let remaining = (time - time::OffsetDateTime::now_utc()).whole_milliseconds();
    if !(1..=150000).contains(&remaining) || request.status != "APPROVED" {
        return Err("Pedido não aprovado ou expirado.".into());
    }
    Ok(Instant::now() + Duration::from_millis((remaining as u64).min(120000)))
}
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
pub(crate) async fn start(
    app: tauri::AppHandle,
    state: &RelayState,
    api_url: String,
    request_id: String,
    operator_token: Option<Zeroizing<String>>,
    port: u16,
    pinned_peer: String,
) -> Result<RelayStatus, String> {
    if !valid_id(&request_id) || port == 0 {
        return Err("Pedido ou porta de relay inválidos.".into());
    }
    app.state::<ConsentState>().revocations.refresh()?;
    let (base, token, request, role, expires) = if let Some(token) = operator_token {
        let base = agent_pairing::origin(&api_url)?;
        if token.is_empty() || token.len() > 8192 {
            return Err("Token de operador inválido.".into());
        }
        let request: Request = agent_pairing::response(
            agent_pairing::client()?
                .get(format!("{base}/api/v1/session-requests/mine/{request_id}"))
                .bearer_auth(token.as_str())
                .send()
                .await
                .map_err(|_| "Não foi possível verificar o pedido do operador.")?,
        )
        .await?;
        if request.id != request_id
            || !valid_id(&request.device_id)
            || !valid_id(&request.operator_id)
            || !matches!(request.scope.as_str(), "VIEW" | "CONTROL")
        {
            return Err("Identificação do pedido inválida.".into());
        }
        let expires = request_deadline(&request)?;
        let local = app.state::<ConsentState>();
        let credentials = agent_pairing::AgentCredentials {
            origin: base.clone(),
            device: request.device_id.clone(),
            token: Zeroizing::new(token.to_string()),
            expires,
        };
        crate::revocation_sync::synchronize(
            &local.revocations,
            &credentials,
            Some(&request.operator_id),
        )
        .await?;
        local
            .revocations
            .ensure_clear(&base, &request.device_id, Some(&request_id))?;
        (base, token, request, "operator", expires)
    } else {
        let auth = app.state::<PairingState>();
        let consent = app.state::<ConsentState>();
        consent.reconcile(&auth).await?;
        let credentials = auth.credentials().await?;
        consent.native_audit.reconcile(&credentials).await?;
        let request = consent
            .relay_binding(&auth, &request_id, &credentials)
            .await?;
        let expires = request_deadline(&request)?.min(credentials.expires);
        (
            credentials.origin,
            credentials.token,
            request,
            "agent",
            expires,
        )
    };
    let host = reqwest::Url::parse(&base)
        .map_err(|_| "Origem inválida.")?
        .host_str()
        .ok_or("Origem sem hostname.")?
        .trim_matches(['[', ']'])
        .to_string();
    let operator_root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "Armazenamento indisponível.")?
        .join("operator-identity");
    let mut bound_operator_key = None;
    state.stop_for_request(None);
    if !state.io_idle() {
        return Err(
            "Aguarde o encerramento do driver anterior antes de confirmar outra identidade.".into(),
        );
    }
    crate::mutual_handshake::trusted_peer(&pinned_peer)?;
    let key = if role == "operator" {
        let key = crate::mutual_pin::operator_key(&operator_root, &base, &request.operator_id)?;
        bound_operator_key = Some(crate::agent_identity::public_key(&key)?);
        key
    } else {
        crate::support_host::host_key(&app, &base, &request.device_id)?
    };
    crate::mutual_pin::confirm(
        &base,
        &request_id,
        &request.operator_id,
        &request.device_id,
        &pinned_peer,
    )?;
    let handshake = crate::mutual_handshake::Handshake::new(
        role,
        &request_id,
        &request.operator_id,
        &request.device_id,
        key,
        &pinned_peer,
    )?;
    let config = WireConfig {
        host: host.clone(),
        port,
        role: role.into(),
        request_id: request_id.clone(),
        scope: request.scope.clone(),
        token,
        expires,
        handshake: Some(handshake),
    };
    let tls = relay_wire::connector()?;
    let (stop, stopped) = watch::channel(false);
    let (outgoing, queue) = mpsc::channel(8);
    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let status = RelayStatus {
        state: "connecting".into(),
        role: role.into(),
        request_id: request_id.clone(),
        device_id: request.device_id,
        operator_id: request.operator_id,
        scope: request.scope,
        host,
        port,
        generation,
        message: "Conectando sinalização TLS experimental; mídia/controle bloqueados.".into(),
        ..Default::default()
    };
    use base64::Engine;
    use sha2::{Digest, Sha256};
    let fingerprint = format!(
        "{:x}",
        Sha256::digest(
            base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(&pinned_peer)
                .map_err(|_| "Pin inválido.")?
        )
    );
    let lease = Arc::new(crate::native_lease::Lease::new(
        crate::native_lease::Binding {
            origin: base.clone(),
            request_id: request_id.clone(),
            operator_id: status.operator_id.clone(),
            device_id: status.device_id.clone(),
            scope: status.scope.clone(),
            generation,
            peer_fingerprint: fingerprint,
        },
        expires,
    ));
    let native =
        crate::native_session::NativeSession::new(lease, role, stop.clone(), outgoing.clone());
    {
        let mut active = state.active.lock().map_err(|_| "Estado indisponível.")?;
        if active.as_ref().is_some_and(|a| {
            !a.native.io_idle() || !matches!(a.status.state.as_str(), "closed" | "error")
        }) {
            return Err("Feche a sinalização atual antes de conectar outra.".into());
        }
        *active = Some(Active {
            status: status.clone(),
            generation,
            stop,
            outgoing,
            native: native.clone(),
            input_sequence: 0,
        });
    }
    crate::safety_tray::set_status(
        &app,
        "Domus RemoteDesk — canal conectando; use o menu para encerrar",
    );
    let shared = state.clone();
    let events = shared.clone();
    let bound_origin = base.clone();
    let bound_device = status.device_id.clone();
    let bound_operator = status.operator_id.clone();
    tokio::spawn(async move {
        let guard = || {
            let app = app.clone();
            let id = request_id.clone();
            let base = bound_origin.clone();
            let device = bound_device.clone();
            let operator = bound_operator.clone();
            let operator_root = operator_root.clone();
            let operator_key = bound_operator_key.clone();
            let native = native.clone();
            async move {
                if role == "operator" {
                    let valid = Instant::now() < expires
                        && operator_key.as_ref().is_none_or(|key| {
                            crate::mutual_pin::operator_current(
                                &operator_root,
                                &base,
                                &operator,
                                key,
                            )
                        })
                        && app
                            .state::<ConsentState>()
                            .revocations
                            .ensure_clear(&base, &device, Some(&id))
                            .is_ok();
                    native.lease.refresh_guard(valid);
                    return valid;
                } // Relay continuously validates remote authorization.
                let auth = app.state::<PairingState>();
                let consent = app.state::<ConsentState>();
                let Ok(credentials) = auth.credentials().await else {
                    native.lease.refresh_guard(false);
                    return false;
                };
                let valid = credentials.origin == base
                    && consent
                        .relay_binding(&auth, &id, &credentials)
                        .await
                        .is_ok();
                native.lease.refresh_guard(valid);
                valid
            }
        };
        let result = relay_wire::run(config, tls, stopped, queue, guard, |event| {
            if let Ok(mut active) = events.active.lock() {
                if let Some(a) = active
                    .as_mut()
                    .filter(|a| a.generation == generation && a.status.state != "closing")
                {
                    match event {
                        WireEvent::Ready => {
                            crate::safety_tray::set_status(
                                &app,
                                "Domus RemoteDesk — canal autenticado; compartilhamento ainda bloqueado",
                            );
                            a.status.state = "handshaking".into();
                            a.status.message = "Verificando assinaturas e identidade remota fixada; nenhuma mídia autorizada.".into();
                        }
                        WireEvent::Received(kind) => {
                            a.status.received += 1;
                            a.status.last_kind = kind;
                        }
                        WireEvent::MutualVerified => {
                            a.status.state="ready".into();
                            a.status.message="Assinatura remota validada pela chave conferida localmente. Compartilhamento ainda exige confirmação da cifra e autorização do monitor no host.".into();
                            a.status.last_kind="mutual-proof-verified".into();
                        }
                        WireEvent::CipherReady => {
                            crate::safety_tray::set_status(
                                &app,
                                "Domus RemoteDesk — canal cifrado; use o menu para encerrar",
                            );
                            a.native.lease.confirmed();
                            a.status.message="Chaves de sessão confirmadas por mensagem cifrada; captura/entrada continuam bloqueadas.".into();
                            a.status.last_kind="cipher-key-confirmed".into();
                        }
                        WireEvent::CipherLive => a.native.lease.fresh_pong(),
                        WireEvent::Data(received) => {
                            match received {
                                crate::encrypted_session::Received::Frame(frame)=>{
                                    if a.native.remote_display()!=Some(frame.display_id){a.native.stop();}
                                    else if a.native.can_view(frame.display_id){
                                        a.status.received+=1;
                                        if app.emit("session:frame",serde_json::json!({"requestId":request_id,"generation":generation,"frame":frame})).is_err(){a.native.stop();}
                                    }
                                },
                                crate::encrypted_session::Received::Input(input)=>{if a.native.command(crate::native_session::Command::Input(input)).is_err(){a.native.stop();}},
                                crate::encrypted_session::Received::MediaReady(id)=>{if a.native.remote_ready(id).is_err(){a.native.stop();}},
                                crate::encrypted_session::Received::ControlPaused=>{a.native.lease.pause_control();},
                                crate::encrypted_session::Received::ReleaseInput
                                    if a.native.command(crate::native_session::Command::Release).is_err() => a.native.stop(),
                                crate::encrypted_session::Received::ReleaseInput=>{},
                                _=>{}
                            }
                        }
                    }
                }
            }
        })
        .await;
        let native_audit = native.audit_binding();
        native.stop();
        if role == "agent" {
            if let Some(binding) = native_audit {
                if let Ok(credentials) = app.state::<PairingState>().credentials().await {
                    if let Ok(resolution) = crate::host_consent::record_native_event(
                        &credentials,
                        &request_id,
                        &binding.pending.session_id,
                        "MEDIA_STOPPED",
                        binding.pending.display_id,
                        binding.pending.control_enabled,
                    )
                    .await
                    {
                        let _ = app
                            .state::<ConsentState>()
                            .native_audit
                            .confirm(&binding.pending, &resolution);
                    }
                }
            }
        }
        crate::safety_tray::set_status(&app, "Domus RemoteDesk — sem sessão remota");
        let _ = app.emit(
            "session:ended",
            serde_json::json!({"requestId":request_id,"generation":generation}),
        );
        if let Ok(mut active) = shared.active.lock() {
            if let Some(a) = active.as_mut().filter(|a| a.generation == generation) {
                a.status.state = if result.is_ok() { "closed" } else { "error" }.into();
                a.status.message = result.err().unwrap_or_else(|| {
                    "Sinalização encerrada localmente. Mídia/controle bloqueados.".into()
                });
            }
        }
    });
    Ok(status)
}
#[tauri::command]
pub async fn connect_agent_mutual_relay(
    app: tauri::AppHandle,
    state: State<'_, RelayState>,
    request_id: String,
    port: u16,
    peer_public_key: String,
) -> Result<RelayStatus, String> {
    start(
        app,
        &state,
        String::new(),
        request_id,
        None,
        port,
        peer_public_key,
    )
    .await
}
#[tauri::command]
pub async fn connect_operator_mutual_relay(
    app: tauri::AppHandle,
    state: State<'_, RelayState>,
    api_url: String,
    request_id: String,
    token: String,
    port: u16,
    peer_public_key: String,
) -> Result<RelayStatus, String> {
    start(
        app,
        &state,
        api_url,
        request_id,
        Some(Zeroizing::new(token)),
        port,
        peer_public_key,
    )
    .await
}
#[tauri::command]
pub async fn relay_status(state: State<'_, RelayState>) -> Result<RelayStatus, String> {
    state.status()
}
#[tauri::command]
pub fn close_relay(
    app: tauri::AppHandle,
    state: State<'_, RelayState>,
) -> Result<RelayStatus, String> {
    state.stop_for_request(None);
    crate::safety_tray::set_status(
        &app,
        "Domus RemoteDesk — encerrando canal e operações nativas",
    );
    state.status()
}
#[tauri::command]
pub fn send_relay_signal(
    state: State<'_, RelayState>,
    kind: String,
    payload: String,
) -> Result<(), String> {
    if kind == "ice"
        && serde_json::from_str::<serde_json::Value>(&payload).is_ok_and(|v| {
            matches!(
                v["type"].as_str(),
                Some("remotedesk-cipher:v1" | "remotedesk-peer-proof:v1")
            )
        })
    {
        return Err("Envelope reservado ao processo nativo.".into());
    }
    let active = state.active.lock().map_err(|_| "Estado indisponível.")?;
    let active = active
        .as_ref()
        .filter(|a| a.status.state == "ready" && a.native.lease.cipher_confirmed())
        .ok_or("Relay ainda não está pronto.")?;
    let signal = Signal { kind, payload };
    if !relay_wire::valid_signal(&active.status.role, &signal, true) {
        return Err("Sinal inválido para o papel local ou maior que 8 KiB.".into());
    }
    active
        .outgoing
        .try_send(signal)
        .map_err(|_| "Fila de sinalização cheia ou encerrada.".into())
}
