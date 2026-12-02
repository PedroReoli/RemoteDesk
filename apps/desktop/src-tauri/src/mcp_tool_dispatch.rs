use crate::{
    mcp_agent_session::AgentSessionManager,
    mcp_audit::{new_correlation_id, AuditLog, AuditOutcome},
    mcp_tool_schemas::{all_tools, authorized_tool_count},
    mcp_tools_execute::{execute_catalog_operation, ExecuteArgs},
    mcp_tools_files::{list_directory, read_file, write_file, ListDirArgs, ReadFileArgs, WriteFileArgs},
    mcp_tools_input::{
        execute_click, execute_drag, execute_press_key, execute_scroll, execute_type, ClickArgs,
        DragArgs, PressKeyArgs, ScrollArgs, TypeArgs,
    },
    mcp_tools_screen::{capture_screenshot, list_monitors, select_monitor, SelectMonitorArgs},
    mcp_tools_system::{
        collect_system_info, list_session_processes, manage_authorized_process, ProcessesArgs,
    },
};
use serde_json::{json, Value};

fn text_result(val: Value) -> Value {
    json!({
        "content": [{
            "type": "text",
            "text": serde_json::to_string_pretty(&val).unwrap_or_else(|_| val.to_string())
        }]
    })
}

fn error_result(correlation_id: &str, message: &str) -> Value {
    json!({
        "isError": true,
        "content": [{
            "type": "text",
            "text": format!("{message} [correlationId: {correlation_id}]")
        }]
    })
}

pub async fn dispatch_tool_call(
    session: &AgentSessionManager,
    audit: &AuditLog,
    name: &str,
    args: Value,
) -> Result<Value, (i32, &'static str)> {
    let corr = new_correlation_id();
    let identity = session.identity_label();

    if name == "remotedesk_status" {
        let snap = session.snapshot();
        let registered = all_tools().len();
        let authorized = snap
            .as_ref()
            .filter(|s| s.active)
            .map(|s| authorized_tool_count(s.permissions))
            .unwrap_or(1);
        let text = match snap {
            Some(s) if s.active => format!(
                "RemoteDesk {}. Servidor MCP ativo (modo: {}, restante: {}s, controle pausado: {}, ferramentas registradas: {}, ferramentas autorizadas: {}).",
                env!("CARGO_PKG_VERSION"),
                s.client.mode,
                s.remaining_seconds,
                s.control_paused,
                registered,
                authorized
            ),
            _ => format!(
                "RemoteDesk {}. Servidor MCP de diagnóstico ativo (ferramentas registradas: {}, autorizadas: 1).",
                env!("CARGO_PKG_VERSION"),
                registered
            ),
        };
        audit.record(
            &corr,
            name,
            AuditOutcome::Succeeded,
            &identity,
            &format!("status authorized={authorized}/{registered}"),
        );
        return Ok(json!({ "content": [{ "type": "text", "text": text }] }));
    }

    let perms = session.permissions();
    let outcome = match name {
        "remotedesk_system_info" => {
            if !perms.system_info {
                Err((true, "Permissão 'system_info' não concedida. Solicite ao usuário na aba Agentes do RemoteDesk.".to_owned()))
            } else {
                Ok(text_result(json!(collect_system_info())))
            }
        }
        "remotedesk_processes" => {
            if !perms.processes_read {
                Err((true, "Permissão 'processes_read' não concedida. Solicite ao usuário na aba Agentes.".to_owned()))
            } else {
                match serde_json::from_value::<ProcessesArgs>(args) {
                    Ok(parsed) => match parsed.action.as_str() {
                        "list" => list_session_processes(
                            parsed.filter.as_deref(),
                            parsed.offset,
                            parsed.limit,
                        )
                        .map(|(items, total)| {
                            text_result(json!({
                                "total": total,
                                "offset": parsed.offset,
                                "processes": items
                            }))
                        })
                        .map_err(|e| (false, e)),
                        "terminate" | "restart" => {
                            if !perms.processes_manage {
                                Err((true, "Permissão 'processes_manage' não concedida para encerrar ou reiniciar aplicativos.".to_owned()))
                            } else if let Some(pid) = parsed.pid {
                                manage_authorized_process(&parsed.action, pid)
                                    .await
                                    .map(text_result)
                                    .map_err(|e| (false, e))
                            } else {
                                Err((false, "Informe 'pid' para encerrar ou reiniciar.".to_owned()))
                            }
                        }
                        _ => Err((false, "Ação inválida. Use 'list', 'terminate' ou 'restart'.".to_owned())),
                    },
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_processes.".to_owned())),
                }
            }
        }
        "remotedesk_list_directory" => {
            if !perms.files_read {
                Err((true, "Permissão 'files_read' não concedida. O usuário precisa escolher uma pasta autorizada na aba Agentes.".to_owned()))
            } else {
                let dir = session
                    .with_session(|s| s.authorized_dir.clone().ok_or_else(|| "Nenhuma pasta autorizada selecionada.".to_owned()))
                    .map_err(|e| (true, e));
                match (dir, serde_json::from_value::<ListDirArgs>(args)) {
                    (Ok(d), Ok(parsed)) => list_directory(&d, parsed).map(text_result).map_err(|e| (false, e)),
                    (Err(e), _) => Err(e),
                    (_, Err(_)) => Err((false, "Argumentos inválidos para remotedesk_list_directory.".to_owned())),
                }
            }
        }
        "remotedesk_read_file" => {
            if !perms.files_read {
                Err((true, "Permissão 'files_read' não concedida.".to_owned()))
            } else {
                let dir = session
                    .with_session(|s| s.authorized_dir.clone().ok_or_else(|| "Nenhuma pasta autorizada selecionada.".to_owned()))
                    .map_err(|e| (true, e));
                match (dir, serde_json::from_value::<ReadFileArgs>(args)) {
                    (Ok(d), Ok(parsed)) => read_file(&d, parsed).map(text_result).map_err(|e| (false, e)),
                    (Err(e), _) => Err(e),
                    (_, Err(_)) => Err((false, "Argumentos inválidos para remotedesk_read_file.".to_owned())),
                }
            }
        }
        "remotedesk_write_file" => {
            if !perms.files_write {
                Err((true, "Permissão 'files_write' não concedida. Solicite ao usuário na aba Agentes.".to_owned()))
            } else {
                let dir = session
                    .with_session(|s| s.authorized_dir.clone().ok_or_else(|| "Nenhuma pasta autorizada selecionada.".to_owned()))
                    .map_err(|e| (true, e));
                match (dir, serde_json::from_value::<WriteFileArgs>(args)) {
                    (Ok(d), Ok(parsed)) => write_file(d, parsed).await.map(text_result).map_err(|e| (false, e)),
                    (Err(e), _) => Err(e),
                    (_, Err(_)) => Err((false, "Argumentos inválidos para remotedesk_write_file.".to_owned())),
                }
            }
        }
        "remotedesk_list_monitors" => {
            if !perms.screen_view {
                Err((true, "Permissão 'screen_view' não concedida.".to_owned()))
            } else {
                list_monitors(session).map(text_result).map_err(|e| (false, e))
            }
        }
        "remotedesk_select_monitor" => {
            if !perms.screen_view {
                Err((true, "Permissão 'screen_view' não concedida.".to_owned()))
            } else {
                match serde_json::from_value::<SelectMonitorArgs>(args) {
                    Ok(parsed) => select_monitor(session, parsed).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Informe monitorId inteiro válido.".to_owned())),
                }
            }
        }
        "remotedesk_screenshot" => {
            if !perms.screen_view {
                Err((true, "Permissão 'screen_view' não concedida.".to_owned()))
            } else {
                capture_screenshot(session).map_err(|e| (false, e))
            }
        }
        "remotedesk_click" => {
            if !perms.screen_view || !perms.input_control {
                Err((true, "Permissões 'screen_view' e 'input_control' são necessárias.".to_owned()))
            } else {
                match serde_json::from_value::<ClickArgs>(args) {
                    Ok(parsed) => execute_click(session, parsed).map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_click.".to_owned())),
                }
            }
        }
        "remotedesk_drag" => {
            if !perms.screen_view || !perms.input_control {
                Err((true, "Permissões 'screen_view' e 'input_control' são necessárias.".to_owned()))
            } else {
                match serde_json::from_value::<DragArgs>(args) {
                    Ok(parsed) => execute_drag(session, parsed).map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_drag.".to_owned())),
                }
            }
        }
        "remotedesk_scroll" => {
            if !perms.screen_view || !perms.input_control {
                Err((true, "Permissões 'screen_view' e 'input_control' são necessárias.".to_owned()))
            } else {
                match serde_json::from_value::<ScrollArgs>(args) {
                    Ok(parsed) => execute_scroll(session, parsed).map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_scroll.".to_owned())),
                }
            }
        }
        "remotedesk_type" => {
            if !perms.input_control {
                Err((true, "Permissão 'input_control' não concedida.".to_owned()))
            } else {
                match serde_json::from_value::<TypeArgs>(args) {
                    Ok(parsed) => execute_type(session, parsed).map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_type.".to_owned())),
                }
            }
        }
        "remotedesk_press_key" => {
            if !perms.input_control {
                Err((true, "Permissão 'input_control' não concedida.".to_owned()))
            } else {
                match serde_json::from_value::<PressKeyArgs>(args) {
                    Ok(parsed) => execute_press_key(session, parsed).map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_press_key.".to_owned())),
                }
            }
        }
        "remotedesk_execute" => {
            if !perms.execute_catalog {
                Err((true, "Permissão 'execute_catalog' não concedida.".to_owned()))
            } else {
                match serde_json::from_value::<ExecuteArgs>(args) {
                    Ok(parsed) => execute_catalog_operation(parsed).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_execute.".to_owned())),
                }
            }
        }
        _ => return Err((-32602, "Unknown tool")),
    };

    match outcome {
        Ok(result) => {
            audit.record(&corr, name, AuditOutcome::Succeeded, &identity, "ok");
            Ok(result)
        }
        Err((denied, message)) => {
            audit.record(
                &corr,
                name,
                if denied {
                    AuditOutcome::Denied
                } else {
                    AuditOutcome::Failed
                },
                &identity,
                &message,
            );
            Ok(error_result(&corr, &message))
        }
    }
}
