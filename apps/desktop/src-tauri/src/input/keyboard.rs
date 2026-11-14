use enigo::{Direction, Enigo, Key, Keyboard};
use serde::{Deserialize, Serialize};

/// Payload recebido do frontend para eventos de teclado.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct KeyboardInputPayload {
    pub kind: String, // "down", "up", "type"
    pub key: Option<String>,
    pub code: Option<String>,
    pub text: Option<String>,
    #[serde(default)]
    pub alt: bool,
    #[serde(default)]
    pub ctrl: bool,
    #[serde(default)]
    pub shift: bool,
    #[serde(default)]
    pub meta: bool,
}

/// Mapeia o nome ou código de tecla recebido do frontend para o enum `enigo::Key`.
pub fn map_key_to_enigo(key_str: &str, code_str: Option<&str>) -> Option<Key> {
    if key_str == " " {
        return Some(Key::Space);
    }
    let key_clean = key_str.trim();

    match key_clean.to_lowercase().as_str() {
        "enter" | "return" => Some(Key::Return),
        "backspace" => Some(Key::Backspace),
        "tab" => Some(Key::Tab),
        "escape" | "esc" => Some(Key::Escape),
        " " | "space" => Some(Key::Space),
        "arrowup" | "up" => Some(Key::UpArrow),
        "arrowdown" | "down" => Some(Key::DownArrow),
        "arrowleft" | "left" => Some(Key::LeftArrow),
        "arrowright" | "right" => Some(Key::RightArrow),
        "delete" | "del" => Some(Key::Delete),
        "home" => Some(Key::Home),
        "end" => Some(Key::End),
        "pageup" => Some(Key::PageUp),
        "pagedown" => Some(Key::PageDown),
        "capslock" => Some(Key::CapsLock),
        "control" | "ctrl" => Some(Key::Control),
        "alt" => Some(Key::Alt),
        "shift" => Some(Key::Shift),
        "meta" | "os" | "win" | "super" => Some(Key::Meta),
        "f1" => Some(Key::F1),
        "f2" => Some(Key::F2),
        "f3" => Some(Key::F3),
        "f4" => Some(Key::F4),
        "f5" => Some(Key::F5),
        "f6" => Some(Key::F6),
        "f7" => Some(Key::F7),
        "f8" => Some(Key::F8),
        "f9" => Some(Key::F9),
        "f10" => Some(Key::F10),
        "f11" => Some(Key::F11),
        "f12" => Some(Key::F12),
        _ => {
            // Se tiver código de tecla específico (KeyboardEvent.code)
            if let Some(code) = code_str {
                match code.to_lowercase().as_str() {
                    "enter" | "numpadenter" => return Some(Key::Return),
                    "backspace" => return Some(Key::Backspace),
                    "tab" => return Some(Key::Tab),
                    "escape" => return Some(Key::Escape),
                    "space" => return Some(Key::Space),
                    "arrowup" => return Some(Key::UpArrow),
                    "arrowdown" => return Some(Key::DownArrow),
                    "arrowleft" => return Some(Key::LeftArrow),
                    "arrowright" => return Some(Key::RightArrow),
                    "delete" => return Some(Key::Delete),
                    _ => {}
                }
            }

            // Se for um único caractere unicode (incluindo ABNT2 ç, letras e números)
            let mut chars = key_clean.chars();
            if let (Some(first), None) = (chars.next(), chars.next()) {
                Some(Key::Unicode(first))
            } else {
                None
            }
        }
    }
}

/// Aplica o estado de teclas modificadoras (Ctrl, Alt, Shift, Meta).
fn apply_modifiers(enigo: &mut Enigo, payload: &KeyboardInputPayload, dir: Direction) {
    if payload.ctrl {
        let _ = enigo.key(Key::Control, dir);
    }
    if payload.alt {
        let _ = enigo.key(Key::Alt, dir);
    }
    if payload.shift {
        let _ = enigo.key(Key::Shift, dir);
    }
    if payload.meta {
        let _ = enigo.key(Key::Meta, dir);
    }
}

/// Executa a injeção do evento de teclado via Enigo.
pub fn execute_keyboard_action(
    enigo: &mut Enigo,
    payload: &KeyboardInputPayload,
) -> Result<(), String> {
    match payload.kind.as_str() {
        "type" => {
            // Digitação direta de texto (suporta ABNT2 com acentuação e 'ç')
            if let Some(ref text) = payload.text {
                enigo
                    .text(text)
                    .map_err(|e| format!("Erro ao digitar texto via Enigo: {:?}", e))?;
                return Ok(());
            }

            if let Some(ref key_str) = payload.key {
                enigo
                    .text(key_str)
                    .map_err(|e| format!("Erro ao digitar caractere via Enigo: {:?}", e))?;
                return Ok(());
            }

            Err("Evento do tipo 'type' requer campo 'text' ou 'key'".into())
        }
        "down" => {
            apply_modifiers(enigo, payload, Direction::Press);

            if let Some(ref key_str) = payload.key {
                if let Some(mapped_key) = map_key_to_enigo(key_str, payload.code.as_deref()) {
                    enigo
                        .key(mapped_key, Direction::Press)
                        .map_err(|e| format!("Erro ao pressionar tecla: {:?}", e))?;
                }
            }
            Ok(())
        }
        "up" => {
            if let Some(ref key_str) = payload.key {
                if let Some(mapped_key) = map_key_to_enigo(key_str, payload.code.as_deref()) {
                    enigo
                        .key(mapped_key, Direction::Release)
                        .map_err(|e| format!("Erro ao liberar tecla: {:?}", e))?;
                }
            }

            apply_modifiers(enigo, payload, Direction::Release);
            Ok(())
        }
        unknown => Err(format!(
            "Tipo de evento de teclado não reconhecido: {}",
            unknown
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_map_key_special_keys() {
        assert_eq!(map_key_to_enigo("Enter", None), Some(Key::Return));
        assert_eq!(map_key_to_enigo("Backspace", None), Some(Key::Backspace));
        assert_eq!(map_key_to_enigo("Tab", None), Some(Key::Tab));
        assert_eq!(map_key_to_enigo("Escape", None), Some(Key::Escape));
        assert_eq!(map_key_to_enigo(" ", None), Some(Key::Space));
        assert_eq!(map_key_to_enigo("ArrowLeft", None), Some(Key::LeftArrow));
        assert_eq!(map_key_to_enigo("Control", None), Some(Key::Control));
    }

    #[test]
    fn test_map_key_unicode_brazilian_characters() {
        // Cedilha
        assert_eq!(map_key_to_enigo("ç", None), Some(Key::Unicode('ç')));
        assert_eq!(map_key_to_enigo("Ç", None), Some(Key::Unicode('Ç')));

        // Caracteres comuns
        assert_eq!(map_key_to_enigo("a", None), Some(Key::Unicode('a')));
        assert_eq!(map_key_to_enigo("1", None), Some(Key::Unicode('1')));
    }

    #[test]
    fn test_keyboard_input_payload_deserialization() {
        let json = r#"{
            "kind": "type",
            "text": "Domus RemoteDesk: ç, ã, é",
            "ctrl": false,
            "alt": false,
            "shift": false,
            "meta": false
        }"#;

        let payload: KeyboardInputPayload =
            serde_json::from_str(json).expect("deserialize keyboard payload");
        assert_eq!(payload.kind, "type");
        assert_eq!(payload.text, Some("Domus RemoteDesk: ç, ã, é".into()));
        assert!(!payload.ctrl);
    }
}
