use crate::{
    agent_pairing::PairingState,
    host_consent::ConsentState,
    relay_client::{RelayState, RelayStatus},
};
use tauri::{Manager, State};
fn new_session_id() -> Result<String, String> {
    use base64::Engine;
    use ring::rand::{SecureRandom, SystemRandom};
    let mut bytes = [0u8; 32];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "Identificador seguro da sessão indisponível.")?;
    Ok(base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes))
}
#[tauri::command]
pub async fn start_native_session(
    app: tauri::AppHandle,
    relay: State<'_, RelayState>,
    request_id: String,
    generation: u64,
    display_id: u32,
) -> Result<RelayStatus, String> {
    let session = relay.selected(&request_id, generation)?;
    let _prompt = session.reserve_prompt()?;
    if session.role != "agent" || !session.lease.channel_fresh() {
        return Err("Host sem handshake/cifra/presença autenticados.".into());
    }
    let auth = app.state::<PairingState>();
    let consent = app.state::<ConsentState>();
    let credentials = auth.credentials().await?;
    let request = consent
        .relay_binding(&auth, &request_id, &credentials)
        .await?;
    let binding = session.lease.binding.clone();
    if credentials.origin != binding.origin
        || request.operator_id != binding.operator_id
        || request.device_id != binding.device_id
        || request.scope != binding.scope
    {
        return Err("Consentimento mudou de identidade ou ação.".into());
    }
    let grant =
        tokio::task::spawn_blocking(move || crate::native_monitor::confirm(binding, display_id))
            .await
            .map_err(|_| "Diálogo de monitor falhou.")??;
    let current = relay.selected(&request_id, generation)?;
    if !std::sync::Arc::ptr_eq(&session, &current) {
        return Err("Conexão mudou durante o consentimento.".into());
    }
    let credentials = auth.credentials().await?;
    if credentials.origin != session.lease.binding.origin {
        return Err("Origem da identidade mudou durante o diálogo.".into());
    }
    consent
        .relay_binding(&auth, &request_id, &credentials)
        .await?;
    let session_id = new_session_id()?;
    let control_enabled = request.scope == "CONTROL";
    let pending = crate::native_audit_store::NativeAuditPending::new(
        credentials.origin.clone(),
        credentials.device.clone(),
        request_id.clone(),
        session_id.clone(),
        display_id,
        control_enabled,
    );
    consent.native_audit.record(&pending)?;
    if let Err(error) = crate::host_consent::record_native_event(
        &credentials,
        &request_id,
        &session_id,
        "MEDIA_STARTED",
        display_id,
        control_enabled,
    )
    .await
    {
        session.stop();
        return Err(format!("{error} Compartilhamento interrompido."));
    }
    let current = relay.selected(&request_id, generation)?;
    if !std::sync::Arc::ptr_eq(&session, &current) || !session.lease.channel_fresh() {
        session.stop();
        return Err(
            "Conexão mudou antes da confirmação central; compartilhamento bloqueado.".into(),
        );
    }
    if let Err(error) = session.bind_audit(crate::native_session::NativeAuditBinding { pending }) {
        session.stop();
        return Err(error);
    }
    if let Err(error) = session.start(grant) {
        session.stop();
        return Err(error);
    }
    crate::safety_tray::set_status(
        &app,
        "Domus RemoteDesk — compartilhamento do host ativo; use o menu para encerrar",
    );
    relay.status()
}
#[tauri::command]
pub fn open_session_view(
    app: tauri::AppHandle,
    relay: State<'_, RelayState>,
    request_id: String,
    generation: u64,
) -> Result<RelayStatus, String> {
    relay.selected(&request_id, generation)?.open_view()?;
    crate::safety_tray::set_status(
        &app,
        "Domus RemoteDesk — visualização remota ativa; use o menu para encerrar",
    );
    relay.status()
}
#[tauri::command]
pub fn close_native_session(
    app: tauri::AppHandle,
    relay: State<'_, RelayState>,
    request_id: String,
    generation: u64,
) -> Result<(), String> {
    relay.stop_selected(&request_id, generation)?;
    crate::safety_tray::set_status(
        &app,
        "Domus RemoteDesk — encerrando canal e operações nativas",
    );
    Ok(())
}
#[tauri::command]
pub fn send_session_input(
    relay: State<'_, RelayState>,
    request_id: String,
    generation: u64,
    event: serde_json::Value,
) -> Result<(), String> {
    relay.send_input(&request_id, generation, event)
}
#[tauri::command]
pub fn pause_native_control(
    relay: State<'_, RelayState>,
    request_id: String,
    generation: u64,
) -> Result<RelayStatus, String> {
    let session = relay.selected(&request_id, generation)?;
    if session.role != "agent" || session.lease.binding.scope != "CONTROL" || !session.running() {
        return Err("Nenhum controle autorizado para pausar neste computador.".into());
    }
    if session.lease.pause_control() {
        eprintln!("[native-session] control-pause-requested");
    }
    relay.status()
}
#[tauri::command]
pub fn release_session_input(
    relay: State<'_, RelayState>,
    request_id: String,
    generation: u64,
) -> Result<(), String> {
    let session = relay.selected(&request_id, generation)?;
    if session.role != "operator"
        || session.lease.binding.scope != "CONTROL"
        || !session.lease.channel_fresh()
    {
        return Err("Limpeza sem canal CONTROL vivo.".into());
    }
    session
        .outgoing
        .try_send(crate::relay_wire::Signal {
            kind: crate::encrypted_session::INTERNAL_DATA_KIND.into(),
            payload: serde_json::json!({"type":"release-input"}).to_string(),
        })
        .map_err(|_| "Fila de limpeza cheia; feche o canal.".into())
}
