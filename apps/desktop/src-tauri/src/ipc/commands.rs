use crate::capture::display::{list_all_monitors, DisplayInfo};
use crate::capture::engine::CaptureManager;
use crate::input::keyboard::KeyboardInputPayload;
use crate::input::mouse::MouseInputPayload;
use crate::input::InputManager;
use std::sync::atomic::AtomicU32;
use std::sync::Arc;
use tauri::{AppHandle, State};

/// Estado global compartilhado da aplicação Tauri.
pub struct AppState {
    pub capture: Arc<CaptureManager>,
    pub input: Arc<InputManager>,
    pub active_display_id: Arc<AtomicU32>,
}

impl AppState {
    pub fn new() -> Result<Self, String> {
        Ok(Self {
            capture: Arc::new(CaptureManager::new()),
            input: Arc::new(InputManager::new()?),
            active_display_id: Arc::new(AtomicU32::new(0)),
        })
    }
}

/// Retorna o status de integridade do motor Rust.
#[tauri::command]
pub fn get_system_status() -> Result<String, String> {
    Ok("Domus RemoteDesk Rust Core: Online".into())
}

/// Enumera todos os monitores físicos conectados ao sistema.
#[tauri::command]
pub async fn list_monitors() -> Result<Vec<DisplayInfo>, String> {
    tokio::task::spawn_blocking(list_all_monitors)
        .await
        .map_err(|_| "Falha ao enumerar monitores.".to_owned())?
}

/// Inicia o pipeline de captura de tela em tempo real no monitor especificado.
#[tauri::command]
pub fn start_capture(
    _app: AppHandle,
    _state: State<'_, AppState>,
    _display_id: u32,
    _fps: u32,
    _quality: u8,
) -> Result<(), String> {
    deny_remote_execution()
}

/// Interrompe o fluxo de captura de tela ativo e libera teclas modificadoras para evitar travamento.
#[tauri::command]
pub fn stop_capture(state: State<'_, AppState>) -> Result<(), String> {
    let _ = state.input.release_all_modifiers();
    state.capture.stop()
}

/// Injeta eventos de movimentação, cliques ou rolagem de mouse.
#[tauri::command]
pub fn inject_mouse(_state: State<'_, AppState>, _event: MouseInputPayload) -> Result<(), String> {
    deny_remote_execution()
}

/// Injeta eventos de digitação ou teclas de teclado.
#[tauri::command]
pub fn inject_keyboard(
    _state: State<'_, AppState>,
    _event: KeyboardInputPayload,
) -> Result<(), String> {
    deny_remote_execution()
}

fn deny_remote_execution() -> Result<(), String> {
    crate::session_pipeline::require_available()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::Ordering;
    #[test]
    fn native_capture_and_input_remain_fail_closed() {
        assert!(deny_remote_execution().is_err());
    }

    #[test]
    fn test_system_status_command() {
        let status = get_system_status();
        assert!(status.is_ok());
        assert_eq!(status.unwrap(), "Domus RemoteDesk Rust Core: Online");
    }

    #[test]
    fn test_app_state_creation() {
        let state = AppState::new();
        assert!(state.is_ok());
        let app_state = state.unwrap();
        assert_eq!(app_state.active_display_id.load(Ordering::SeqCst), 0);
        assert!(!app_state.capture.is_running());
    }
}
