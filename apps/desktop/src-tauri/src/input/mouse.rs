use enigo::{Axis, Button, Coordinate, Direction, Enigo, Mouse};
use serde::{Deserialize, Serialize};
use std::thread;
use std::time::Duration;

/// Payload recebido do frontend para eventos de mouse.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct MouseInputPayload {
    pub kind: String, // "move", "down", "up", "click", "double_click", "scroll"
    pub x_norm: f64,  // 0.0 a 1.0
    pub y_norm: f64,  // 0.0 a 1.0
    pub button: Option<String>, // "left", "right", "middle"
    pub delta_x: Option<f64>,
    pub delta_y: Option<f64>,
}

/// Transforma coordenadas normalizadas (0.0 a 1.0) em coordenadas absolutas de pixel do monitor.
pub fn calculate_pixel_coords(
    x_norm: f64,
    y_norm: f64,
    monitor_x: i32,
    monitor_y: i32,
    width: u32,
    height: u32,
) -> (i32, i32) {
    let clamped_x = x_norm.clamp(0.0, 1.0);
    let clamped_y = y_norm.clamp(0.0, 1.0);

    let px = monitor_x + (clamped_x * width as f64).round() as i32;
    let py = monitor_y + (clamped_y * height as f64).round() as i32;

    (px, py)
}

/// Converte a string descritiva do botão no enum `enigo::Button`.
pub fn parse_button(button_str: Option<&str>) -> Button {
    match button_str.unwrap_or("left").to_lowercase().as_str() {
        "right" => Button::Right,
        "middle" => Button::Middle,
        _ => Button::Left,
    }
}

/// Executa a simulação da ação de mouse utilizando o driver Enigo.
pub fn execute_mouse_action(
    enigo: &mut Enigo,
    payload: &MouseInputPayload,
    geometry: (i32, i32, u32, u32),
) -> Result<(), String> {
    let (mon_x, mon_y, width, height) = geometry;
    let (px, py) =
        calculate_pixel_coords(payload.x_norm, payload.y_norm, mon_x, mon_y, width, height);
    let button = parse_button(payload.button.as_deref());

    match payload.kind.as_str() {
        "move" => {
            enigo
                .move_mouse(px, py, Coordinate::Abs)
                .map_err(|e| format!("Erro ao mover mouse: {:?}", e))?;
        }
        "down" => {
            enigo
                .move_mouse(px, py, Coordinate::Abs)
                .map_err(|e| format!("Erro ao posicionar mouse: {:?}", e))?;
            enigo
                .button(button, Direction::Press)
                .map_err(|e| format!("Erro ao pressionar botão do mouse: {:?}", e))?;
        }
        "up" => {
            enigo
                .move_mouse(px, py, Coordinate::Abs)
                .map_err(|e| format!("Erro ao posicionar mouse: {:?}", e))?;
            enigo
                .button(button, Direction::Release)
                .map_err(|e| format!("Erro ao liberar botão do mouse: {:?}", e))?;
        }
        "click" => {
            enigo
                .move_mouse(px, py, Coordinate::Abs)
                .map_err(|e| format!("Erro ao posicionar mouse: {:?}", e))?;
            enigo
                .button(button, Direction::Click)
                .map_err(|e| format!("Erro ao clicar botão do mouse: {:?}", e))?;
        }
        "double_click" => {
            enigo
                .move_mouse(px, py, Coordinate::Abs)
                .map_err(|e| format!("Erro ao posicionar mouse: {:?}", e))?;
            enigo
                .button(button, Direction::Click)
                .map_err(|e| format!("Erro no primeiro clique duplo: {:?}", e))?;
            thread::sleep(Duration::from_millis(50));
            enigo
                .button(button, Direction::Click)
                .map_err(|e| format!("Erro no segundo clique duplo: {:?}", e))?;
        }
        "scroll" => {
            if let Some(dy) = payload.delta_y {
                let scroll_clicks = (-dy / 30.0).round() as i32;
                if scroll_clicks != 0 {
                    let _ = enigo.scroll(scroll_clicks, Axis::Vertical);
                }
            }
            if let Some(dx) = payload.delta_x {
                let scroll_clicks = (-dx / 30.0).round() as i32;
                if scroll_clicks != 0 {
                    let _ = enigo.scroll(scroll_clicks, Axis::Horizontal);
                }
            }
        }
        unknown => {
            return Err(format!(
                "Tipo de evento de mouse não reconhecido: {}",
                unknown
            ));
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_calculate_pixel_coords_boundaries() {
        let mon_x = 0;
        let mon_y = 0;
        let width = 1920;
        let height = 1080;

        // Canto superior esquerdo
        assert_eq!(
            calculate_pixel_coords(0.0, 0.0, mon_x, mon_y, width, height),
            (0, 0)
        );

        // Centro da tela
        assert_eq!(
            calculate_pixel_coords(0.5, 0.5, mon_x, mon_y, width, height),
            (960, 540)
        );

        // Canto inferior direito
        assert_eq!(
            calculate_pixel_coords(1.0, 1.0, mon_x, mon_y, width, height),
            (1920, 1080)
        );

        // Clamping para valores além do limite
        assert_eq!(
            calculate_pixel_coords(-0.5, 1.5, mon_x, mon_y, width, height),
            (0, 1080)
        );
    }

    #[test]
    fn test_calculate_pixel_coords_with_monitor_offset() {
        let mon_x = 1920;
        let mon_y = 100;
        let width = 2560;
        let height = 1440;

        assert_eq!(
            calculate_pixel_coords(0.0, 0.0, mon_x, mon_y, width, height),
            (1920, 100)
        );

        assert_eq!(
            calculate_pixel_coords(1.0, 1.0, mon_x, mon_y, width, height),
            (1920 + 2560, 100 + 1440)
        );
    }

    #[test]
    fn test_parse_button() {
        assert_eq!(parse_button(Some("left")), Button::Left);
        assert_eq!(parse_button(Some("right")), Button::Right);
        assert_eq!(parse_button(Some("middle")), Button::Middle);
        assert_eq!(parse_button(None), Button::Left);
        assert_eq!(parse_button(Some("LEFT")), Button::Left);
    }

    #[test]
    fn test_mouse_input_payload_deserialization() {
        let json = r#"{
            "kind": "click",
            "x_norm": 0.45,
            "y_norm": 0.65,
            "button": "left"
        }"#;

        let payload: MouseInputPayload =
            serde_json::from_str(json).expect("deserialize mouse payload");
        assert_eq!(payload.kind, "click");
        assert_eq!(payload.x_norm, 0.45);
        assert_eq!(payload.y_norm, 0.65);
        assert_eq!(payload.button, Some("left".into()));
        assert_eq!(payload.delta_x, None);
    }
}
