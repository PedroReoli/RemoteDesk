use serde_json::Value;

pub const MIN_INTENT_CHARS: usize = 3;
pub const MAX_INTENT_CHARS: usize = 60;

pub fn requires_intent(tool_name: &str) -> bool {
    matches!(
        tool_name,
        "remotedesk_click"
            | "remotedesk_drag"
            | "remotedesk_scroll"
            | "remotedesk_type"
            | "remotedesk_press_key"
            | "remotedesk_press_keys"
            | "remotedesk_write_file"
            | "remotedesk_apply_patch"
            | "remotedesk_execute"
            | "remotedesk_manage_app"
            | "remotedesk_manage_window"
            | "remotedesk_focus_window"
            | "remotedesk_minimize_window"
            | "remotedesk_maximize_window"
            | "remotedesk_move_window"
            | "remotedesk_dev_test"
            | "remotedesk_dev_build"
            | "remotedesk_browser_open"
            | "remotedesk_browser_navigate"
            | "remotedesk_browser_click"
            | "remotedesk_browser_fill"
            | "remotedesk_browser_scroll"
            | "remotedesk_browser_back"
            | "remotedesk_browser_eval"
            | "remotedesk_browser_close_tab"
            | "remotedesk_pause_control"
            | "remotedesk_resume_control"
    )
}

pub fn validate_and_extract_intent(args: &Value) -> Result<String, String> {
    let raw = args
        .get("intent")
        .or_else(|| args.get("actionDescription"))
        .ok_or_else(|| {
            "INVALID_INTENT_LENGTH: Campo obrigatório 'intent' ausente (entre 3 e 60 caracteres)."
                .to_owned()
        })?;
    let text = raw
        .as_str()
        .ok_or_else(|| "O campo 'intent' deve ser uma string válida.".to_owned())?;
    let trimmed = text.trim();
    let count = trimmed.chars().count();
    if count < MIN_INTENT_CHARS {
        return Err(format!(
            "INVALID_INTENT_LENGTH: A intenção deve possuir ao menos {MIN_INTENT_CHARS} caracteres."
        ));
    }
    if trimmed.chars().any(char::is_control) {
        return Err("O campo 'intent' deve ser uma única linha sem caracteres de controle.".to_owned());
    }
    if count > MAX_INTENT_CHARS {
        return Err(format!(
            "INVALID_INTENT_LENGTH: A intenção deve possuir até {MAX_INTENT_CHARS} caracteres (atual: {count})."
        ));
    }
    Ok(trimmed.to_owned())
}

pub fn build_factual_operation(tool_name: &str, args: &Value) -> String {
    match tool_name {
        "remotedesk_click" => {
            let btn = args["button"].as_str().unwrap_or("left");
            let dbl = args["doubleClick"].as_bool().unwrap_or(false);
            let x = args["x"].as_f64().unwrap_or(0.0);
            let y = args["y"].as_f64().unwrap_or(0.0);
            let kind = if dbl { "Duplo clique" } else { "Clique" };
            format!("{kind} ({btn}) em X={x:.0}, Y={y:.0}")
        }
        "remotedesk_drag" => {
            let sx = args["startX"].as_f64().unwrap_or(0.0);
            let sy = args["startY"].as_f64().unwrap_or(0.0);
            let ex = args["endX"].as_f64().unwrap_or(0.0);
            let ey = args["endY"].as_f64().unwrap_or(0.0);
            format!("Arraste de ({sx:.0},{sy:.0}) para ({ex:.0},{ey:.0})")
        }
        "remotedesk_scroll" => {
            let x = args["x"].as_f64().unwrap_or(0.0);
            let y = args["y"].as_f64().unwrap_or(0.0);
            let dy = args["deltaY"].as_f64().unwrap_or(0.0);
            format!("Rolagem (deltaY={dy:.1}) em X={x:.0}, Y={y:.0}")
        }
        "remotedesk_type" => {
            let len = args["text"].as_str().map_or(0, |s| s.chars().count());
            format!("Digitação de {len} caractere(s) na janela em foco")
        }
        "remotedesk_press_key" => {
            let key = args["key"].as_str().unwrap_or("?");
            format!("Tecla '{key}'")
        }
        "remotedesk_press_keys" => {
            let count = args["keys"].as_array().map_or(0, Vec::len);
            format!("Sequência de {count} teclas")
        }
        "remotedesk_execute" => {
            let op = args["operationId"].as_str().unwrap_or("?");
            let app = args["args"]["appId"].as_str().unwrap_or("");
            if app.is_empty() {
                format!("Catálogo administrativo: {op}")
            } else {
                format!("Catálogo administrativo: {op} ({app})")
            }
        }
        "remotedesk_write_file" => "Escrita em arquivo no workspace autorizado".to_owned(),
        "remotedesk_apply_patch" => "Aplicação de patch em arquivo autorizado".to_owned(),
        "remotedesk_browser_open" => "Abrir aba no navegador isolado".to_owned(),
        "remotedesk_browser_navigate" => "Navegar na aba isolada".to_owned(),
        "remotedesk_browser_click" => "Clicar em elemento da aba isolada".to_owned(),
        "remotedesk_browser_fill" => "Preencher campo na aba isolada".to_owned(),
        "remotedesk_browser_scroll" => "Rolar a aba isolada".to_owned(),
        "remotedesk_browser_close_tab" => "Fechar a aba isolada".to_owned(),
        "remotedesk_manage_app" => {
            let action = args["action"].as_str().unwrap_or("?");
            format!("Gerenciamento de aplicativo ({action})")
        }
        "remotedesk_manage_window" | "remotedesk_focus_window" | "remotedesk_minimize_window" | "remotedesk_maximize_window" | "remotedesk_move_window" => {
            let action = args["action"].as_str().unwrap_or(tool_name.trim_start_matches("remotedesk_"));
            format!("Janela ({action})")
        }
        _ => format!("Operação {tool_name}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_required_intent_and_rejects_invalid_values() {
        assert!(requires_intent("remotedesk_click"));
        assert!(!requires_intent("remotedesk_status"));

        assert!(validate_and_extract_intent(&json!({ "x": 10 })).is_err());
        assert!(validate_and_extract_intent(&json!({ "intent": 123 })).is_err());
        assert!(validate_and_extract_intent(&json!({ "intent": "   " })).is_err());
        assert!(validate_and_extract_intent(&json!({ "intent": "ok\nline" })).is_err());
        let long = "a".repeat(MAX_INTENT_CHARS + 1);
        assert!(validate_and_extract_intent(&json!({ "intent": long })).is_err());

        assert_eq!(
            validate_and_extract_intent(&json!({ "intent": " Abrindo aba " })).unwrap(),
            "Abrindo aba"
        );
        assert_eq!(
            validate_and_extract_intent(&json!({ "actionDescription": "Rolando" })).unwrap(),
            "Rolando"
        );
    }

    #[test]
    fn factual_summary_never_exposes_typed_text() {
        let factual = build_factual_operation(
            "remotedesk_type",
            &json!({ "text": "super-secret-password", "intent": "Preenchendo campo" }),
        );
        assert!(!factual.contains("super-secret-password"));
        assert!(factual.contains("21 caractere(s)"));
    }
}
