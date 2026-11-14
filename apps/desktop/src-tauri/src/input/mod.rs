pub mod keyboard;
pub mod mouse;

pub use keyboard::{execute_keyboard_action, KeyboardInputPayload};
pub use mouse::{execute_mouse_action, MouseInputPayload};

use enigo::{Direction, Enigo, Key, Keyboard, Settings};
use std::sync::Mutex;

/// Gerenciador thread-safe para simulação de entrada de mouse e teclado via Enigo.
pub struct InputManager {
    enigo: Mutex<Enigo>,
}

impl InputManager {
    pub fn new() -> Result<Self, String> {
        let enigo = Enigo::new(&Settings::default())
            .map_err(|e| format!("Falha ao inicializar o driver Enigo: {:?}", e))?;
        Ok(Self {
            enigo: Mutex::new(enigo),
        })
    }

    /// Processa a injeção de eventos de mouse.
    pub fn inject_mouse(
        &self,
        payload: &MouseInputPayload,
        geometry: (i32, i32, u32, u32),
    ) -> Result<(), String> {
        crate::session_pipeline::require_available()?;
        let mut enigo = self
            .enigo
            .lock()
            .map_err(|e| format!("Lock do driver Enigo envenenado: {}", e))?;
        execute_mouse_action(&mut enigo, payload, geometry)
    }

    /// Processa a injeção de eventos de teclado.
    pub fn inject_keyboard(&self, payload: &KeyboardInputPayload) -> Result<(), String> {
        crate::session_pipeline::require_available()?;
        let mut enigo = self
            .enigo
            .lock()
            .map_err(|e| format!("Lock do driver Enigo envenenado: {}", e))?;
        execute_keyboard_action(&mut enigo, payload)
    }

    /// Libera todas as teclas modificadoras (Shift, Control, Alt, Meta) para evitar travamento em desconexão.
    pub fn release_all_modifiers(&self) -> Result<(), String> {
        let mut enigo = self
            .enigo
            .lock()
            .map_err(|e| format!("Lock do driver Enigo envenenado: {}", e))?;
        let _ = enigo.key(Key::Shift, Direction::Release);
        let _ = enigo.key(Key::Control, Direction::Release);
        let _ = enigo.key(Key::Alt, Direction::Release);
        let _ = enigo.key(Key::Meta, Direction::Release);
        Ok(())
    }
}

impl Default for InputManager {
    fn default() -> Self {
        Self::new().expect("Falha ao criar InputManager padrão")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_input_manager_creation() {
        let manager = InputManager::new();
        assert!(manager.is_ok());
    }

    #[test]
    fn test_release_all_modifiers() {
        let manager = InputManager::new().expect("InputManager creation");
        assert!(manager.release_all_modifiers().is_ok());
    }
}
