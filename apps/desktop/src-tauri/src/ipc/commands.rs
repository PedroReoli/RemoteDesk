use crate::capture::display::{get_monitor_geometry, list_all_monitors, DisplayInfo};
use crate::capture::engine::{CaptureConfig, CaptureManager};
use crate::input::keyboard::KeyboardInputPayload;
use crate::input::mouse::MouseInputPayload;
use crate::input::InputManager;
use std::sync::atomic::{AtomicU32, Ordering};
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
pub fn list_monitors() -> Result<Vec<DisplayInfo>, String> {
    list_all_monitors()
}

/// Inicia o pipeline de captura de tela em tempo real no monitor especificado.
#[tauri::command]
pub fn start_capture(
    app: AppHandle,
    state: State<'_, AppState>,
    display_id: u32,
    fps: u32,
    quality: u8,
) -> Result<(), String> {
    state.active_display_id.store(display_id, Ordering::SeqCst);

    let config = CaptureConfig {
        display_id,
        fps,
        quality,
    };

    state.capture.start(config, app)
}

/// Interrompe o fluxo de captura de tela ativo e libera teclas modificadoras para evitar travamento.
#[tauri::command]
pub fn stop_capture(state: State<'_, AppState>) -> Result<(), String> {
    let _ = state.input.release_all_modifiers();
    state.capture.stop()
}

/// Injeta eventos de movimentação, cliques ou rolagem de mouse.
#[tauri::command]
pub fn inject_mouse(state: State<'_, AppState>, event: MouseInputPayload) -> Result<(), String> {
    let display_id = state.active_display_id.load(Ordering::SeqCst);
    let geometry = get_monitor_geometry(display_id).unwrap_or((0, 0, 1920, 1080));
    state.input.inject_mouse(&event, geometry)
}

/// Injeta eventos de digitação ou teclas de teclado.
#[tauri::command]
pub fn inject_keyboard(state: State<'_, AppState>, event: KeyboardInputPayload) -> Result<(), String> {
    state.input.inject_keyboard(&event)
}

#[cfg(test)]
mod tests {
    use super::*;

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
