use crate::{
    agent_pairing::PairingState,
    host_consent::ConsentState,
    relay_client::{RelayState, RelayStatus},
};
use tauri::{Manager, State};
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
    if let Err(error) = session.start(grant) {
        session.stop();
        return Err(error);
    }
    relay.status()
}
#[tauri::command]
pub fn open_session_view(
    relay: State<'_, RelayState>,
    request_id: String,
    generation: u64,
) -> Result<RelayStatus, String> {
    relay.selected(&request_id, generation)?.open_view()?;
    relay.status()
}
#[tauri::command]
pub fn close_native_session(
    relay: State<'_, RelayState>,
    request_id: String,
    generation: u64,
) -> Result<(), String> {
    relay.stop_selected(&request_id, generation)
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
