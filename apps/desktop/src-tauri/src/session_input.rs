//! Validates decrypted data into native payloads; never calls an input driver.
use crate::input::{KeyboardInputPayload, MouseInputPayload};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(tag = "device", rename_all = "lowercase", deny_unknown_fields)]
enum WireInput {
    Mouse {
        kind: String,
        x_norm: f64,
        y_norm: f64,
        button: Option<String>,
        delta_x: Option<f64>,
        delta_y: Option<f64>,
    },
    Keyboard {
        kind: String,
        key: Option<String>,
        code: Option<String>,
        text: Option<String>,
        #[serde(default)]
        alt: bool,
        #[serde(default)]
        ctrl: bool,
        #[serde(default)]
        shift: bool,
        #[serde(default)]
        meta: bool,
    },
}
#[derive(Clone)]
pub enum NativeInput {
    Mouse(MouseInputPayload),
    Keyboard(KeyboardInputPayload),
}
#[derive(Default)]
pub struct InputDecoder {
    next: u64,
    closed: bool,
}
impl InputDecoder {
    pub fn close(&mut self) {
        self.closed = true;
    }
    pub fn parse(&mut self, json: &str, scope: &str) -> Result<NativeInput, String> {
        let result = self.parse_inner(json, scope);
        if result.is_err() {
            self.close();
        }
        result
    }
    fn parse_inner(&mut self, json: &str, scope: &str) -> Result<NativeInput, String> {
        if self.closed || scope != "CONTROL" || json.len() > 4096 {
            return Err("Entrada sem CONTROL ou canal encerrado.".into());
        }
        let mut value: serde_json::Value =
            serde_json::from_str(json).map_err(|_| "Entrada inválida.")?;
        let object = value.as_object_mut().ok_or("Entrada não é objeto.")?;
        if object.remove("type") != Some(serde_json::json!("input"))
            || object.remove("seq").and_then(|v| v.as_u64()) != Some(self.next)
            || self.next >= 9_007_199_254_740_991 - 1
        {
            return Err("Tipo ou sequência de entrada inválidos.".into());
        }
        let wire: WireInput =
            serde_json::from_value(value).map_err(|_| "Campos de entrada inválidos.")?;
        let bounded = |n: f64| n.is_finite() && (0.0..=1.0).contains(&n);
        let delta = |n: Option<f64>| n.is_none_or(|n| n.is_finite() && n.abs() <= 100.0);
        let result = match wire {
            WireInput::Mouse {
                kind,
                x_norm,
                y_norm,
                button,
                delta_x,
                delta_y,
            } => {
                if !matches!(
                    kind.as_str(),
                    "move" | "down" | "up" | "click" | "double_click" | "scroll"
                ) || !bounded(x_norm)
                    || !bounded(y_norm)
                    || !delta(delta_x)
                    || !delta(delta_y)
                    || button
                        .as_ref()
                        .is_some_and(|s| !matches!(s.as_str(), "left" | "right" | "middle"))
                {
                    return Err("Ação de mouse inválida.".into());
                }
                NativeInput::Mouse(MouseInputPayload {
                    kind,
                    x_norm,
                    y_norm,
                    button,
                    delta_x,
                    delta_y,
                })
            }
            WireInput::Keyboard {
                kind,
                key,
                code,
                text,
                alt,
                ctrl,
                shift,
                meta,
            } => {
                // JS contract limits UTF-16 units, not UTF-8 bytes or Unicode scalars.
                if key.as_ref().is_some_and(|s| s.encode_utf16().count() > 64)
                    || code.as_ref().is_some_and(|s| s.encode_utf16().count() > 64)
                    || text
                        .as_ref()
                        .is_some_and(|s| s.encode_utf16().count() > 128)
                    || match kind.as_str() {
                        "type" => text.as_ref().is_none_or(|s| s.is_empty()),
                        "down" | "up" => key.as_ref().is_none_or(|s| s.is_empty()),
                        _ => true,
                    }
                {
                    return Err("Ação de teclado inválida.".into());
                }
                NativeInput::Keyboard(KeyboardInputPayload {
                    kind,
                    key,
                    code,
                    text,
                    alt,
                    ctrl,
                    shift,
                    meta,
                })
            }
        };
        self.next += 1;
        Ok(result)
    }
}
