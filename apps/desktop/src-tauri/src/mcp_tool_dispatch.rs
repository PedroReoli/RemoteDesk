use crate::{
    mcp_agent_session::AgentSessionManager,
    mcp_audit::{new_correlation_id, AuditLog, AuditOutcome},
    mcp_tool_schemas::readiness_summary,
    mcp_tools_browser::{
        run_browser_op, BrowserClickArgs, BrowserFillArgs, BrowserScrollArgs, BrowserTabArgs,
        BrowserUrlArgs,
    },
    mcp_tools_dev::{git_diff_summary, git_history, git_status, run_build, run_tests, GitDiffSummaryArgs, GitHistoryArgs, GitStatusArgs, RunProjectArgs},
    mcp_tools_execute::{
        execute_catalog_operation, list_authorized_apps_catalog, ExecuteArgs,
    },
    mcp_tools_files::{
        apply_patch, list_directory, read_file, search_files, write_file, ApplyPatchArgs,
        ListDirArgs, ReadFileArgs, SearchFilesArgs, WriteFileArgs,
    },
    mcp_tools_input::{
        execute_click, execute_drag, execute_press_key, execute_scroll, execute_type, ClickArgs,
        DragArgs, PressKeyArgs, PressKeysArgs, ScrollArgs, TypeArgs,
    },
    mcp_tools_screen::{capture_screenshot, list_monitors, select_monitor, SelectMonitorArgs},
    mcp_tools_system::{
        collect_system_info, list_session_processes, manage_authorized_process, ProcessesArgs,
    },
    mcp_tools_windows::{
        capture_window, focus_window, get_active_window, list_windows, maximize_window,
        minimize_window, move_window, HwndArgs, MoveWindowArgs,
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

fn classify_error(denied: bool, msg: &str) -> (&'static str, &'static str, bool) {
    if msg.starts_with("INVALID_INTENT_LENGTH:") {
        ("INVALID_INTENT_LENGTH", "shorten_intent_to_60_chars", true)
    } else if msg.starts_with("FOCUS_NOT_CONFIRMED:") {
        ("FOCUS_NOT_CONFIRMED", "verify_window_with_fresh_capture", true)
    } else if msg.starts_with("HUMAN_INPUT_DETECTED:") {
        ("HUMAN_INPUT_DETECTED", "wait_for_local_user", false)
    } else if msg.starts_with("MONITOR_NOT_AUTHORIZED:") {
        ("MONITOR_NOT_AUTHORIZED", "authorize_monitor_in_agentes", true)
    } else if msg.starts_with("KEYBOARD_TARGET_REQUIRED:") {
        ("KEYBOARD_TARGET_REQUIRED", "call_remotedesk_get_active_window", true)
    } else if msg.starts_with("UNSUPPORTED_KEY:") {
        ("UNSUPPORTED_KEY", "use_named_key_or_remotedesk_type", false)
    } else if msg.contains("pausado") {
        ("CONTROL_PAUSED", "resume_control", true)
    } else if msg.contains("expirad") {
        ("IO_CONSENT_EXPIRED", "renew_local_consent", true)
    } else if msg.contains("Nenhuma pasta") || msg.contains("Workspace") {
        ("WORKSPACE_NOT_SELECTED", "select_workspace", true)
    } else if msg.contains("monitor") && msg.contains("Nenhum") {
        ("MONITOR_NOT_AUTHORIZED", "select_monitor", true)
    } else if msg.contains("área de trabalho segura") || msg.contains("UAC") {
        ("SECURE_DESKTOP_BLOCKED", "switch_to_standard_window", true)
    } else if denied {
        ("PERMISSION_DENIED", "grant_permission_in_agentes", true)
    } else {
        ("OPERATION_FAILED", "inspect_error_and_retry", false)
    }
}

fn error_result(correlation_id: &str, denied: bool, message: &str, keys_sent: Option<usize>) -> Value {
    let (code, action, retryable) = classify_error(denied, message);
    let mut payload = json!({
        "code": code,
        "message": message,
        "requiredAction": action,
        "retryable": retryable && !keys_sent.is_some_and(|sent| sent > 0),
        "correlationId": correlation_id
    });
    if let Some(sent) = keys_sent {
        payload["keysSent"] = json!(sent);
    }
    json!({
        "isError": true,
        "content": [{ "type": "text", "text": payload.to_string() }]
    })
}

pub async fn dispatch_tool_call(
    session: &AgentSessionManager,
    audit: &AuditLog,
    name: &str,
    args: Value,
    authorization_ms: u64,
) -> Result<Value, (i32, &'static str)> {
    let started = std::time::Instant::now();
    let corr = new_correlation_id();
    let identity = session.identity_label();
    let diagnose = |code: &str| audit.diagnostics.record(
        &corr, name, code, authorization_ms, started.elapsed().as_millis() as u64,
    );

    if name == "remotedesk_status" {
        let snap = session.snapshot();
        let summary = readiness_summary(snap.as_ref());
        let text = match snap {
            Some(s) if s.active => format!(
                "RemoteDesk {}. Servidor MCP ativo (modo: {}, restante: {}, controle pausado: {}, registradas: {}, autorizadas: {}, prontas: {}).",
                env!("CARGO_PKG_VERSION"),
                s.client.mode,
                if s.infinite { "sem limite".to_owned() } else { format!("{}s", s.remaining_seconds) },
                s.control_paused,
                summary["registered"],
                summary["authorized"],
                summary["ready"]
            ),
            _ => format!(
                "RemoteDesk {}. Servidor MCP ativo (registradas: {}, prontas: {}).",
                env!("CARGO_PKG_VERSION"),
                summary["registered"],
                summary["ready"]
            ),
        };
        audit.record(&corr, name, AuditOutcome::Succeeded, &identity, "status");
        diagnose("OK");
        return Ok(json!({ "content": [{ "type": "text", "text": text }] }));
    }

    if name == "remotedesk_get_permissions" {
        let snap = session.snapshot();
        let summary = readiness_summary(snap.as_ref());
        let payload = match snap {
            Some(s) => json!({
                "oauthActive": s.client.mode == "oauth" && s.active,
                "sessionActive": s.active,
                "authorizationState": if !s.active { "session_inactive" }
                    else if s.permissions == Default::default() { "awaiting_local_consent" }
                    else { "authorized" },
                "revoked": s.revoked,
                "controlPaused": s.control_paused,
                "remainingSeconds": s.remaining_seconds,
                "infinite": s.infinite,
                "permissions": s.permissions,
                "approvedMonitors": s.approved_monitors,
                "selectedMonitor": s.selected_monitor,
                "workspaces": s.workspaces,
                "readiness": summary,
                "authorizedAppsCount": list_authorized_apps_catalog().len()
            }),
            None => json!({ "oauthActive": false, "sessionActive": false, "authorizationState": "session_inactive", "readiness": summary }),
        };
        audit.record(&corr, name, AuditOutcome::Succeeded, &identity, "permissions");
        diagnose("OK");
        return Ok(text_result(payload));
    }

    let perms = session.permissions();
    let needs_intent = crate::mcp_intent::requires_intent(name)
        || (name == "remotedesk_processes"
            && matches!(args["action"].as_str(), Some("terminate" | "restart")));
    let mut intent_text: Option<String> = None;
    let mut factual_text: Option<String> = None;
    let pulse_xy = (
        args["x"].as_f64(),
        args["y"].as_f64(),
        args["button"].as_str().unwrap_or("left").to_owned(),
    );
    let monitor_id = session.snapshot().and_then(|s| s.selected_monitor.map(|m| m.id));
    let op_started = std::time::Instant::now();
    if needs_intent {
        if session.is_control_paused()
            && !matches!(name, "remotedesk_resume_control" | "remotedesk_pause_control")
        {
            let msg = "Controle pausado pelo usuário no RemoteDesk. Aguarde a retomada e capture uma nova tela.".to_owned();
            audit.record(&corr, name, AuditOutcome::Denied, &identity, &msg);
            diagnose(classify_error(true, &msg).0);
            return Ok(error_result(&corr, true, &msg, (name == "remotedesk_press_keys").then_some(0)));
        }
        match crate::mcp_intent::validate_and_extract_intent(&args) {
            Ok(intent) => {
                let factual = crate::mcp_intent::build_factual_operation(name, &args);
                session.begin_operation(name, &intent, &factual, monitor_id);
                intent_text = Some(intent);
                factual_text = Some(factual);
            }
            Err(msg) => {
                audit.record(&corr, name, AuditOutcome::Denied, &identity, &msg);
                diagnose(classify_error(false, &msg).0);
                return Ok(error_result(&corr, false, &msg, (name == "remotedesk_press_keys").then_some(0)));
            }
        }
        if matches!(
            name,
            "remotedesk_click" | "remotedesk_drag" | "remotedesk_scroll" | "remotedesk_type" | "remotedesk_press_key" | "remotedesk_press_keys"
        ) {
            session.mark_agent_input();
        }
    }
    let mut keyboard_keys_sent = (name == "remotedesk_press_keys").then_some(0);
    let outcome: Result<Value, (bool, String)> = match name {
        "remotedesk_system_info" => {
            if !perms.system_info {
                Err((true, "Permissão 'systemInfo' não concedida na aba Agentes.".into()))
            } else {
                Ok(text_result(json!(collect_system_info())))
            }
        }
        "remotedesk_processes" => {
            if !perms.processes_read {
                Err((true, "Permissão 'processesRead' não concedida na aba Agentes.".into()))
            } else {
                match serde_json::from_value::<ProcessesArgs>(args) {
                    Ok(p) => match p.action.as_str() {
                        "list" => list_session_processes(p.filter.as_deref(), p.offset, p.limit)
                            .map(|(items, total)| text_result(json!({ "total": total, "offset": p.offset, "processes": items })))
                            .map_err(|e| (false, e)),
                        "terminate" | "restart" => {
                            if !perms.processes_manage {
                                Err((true, "Permissão 'processesManage' não concedida.".into()))
                            } else if let Some(pid) = p.pid {
                                manage_authorized_process(&p.action, pid).await.map(text_result).map_err(|e| (false, e))
                            } else {
                                Err((false, "Informe 'pid' para encerrar ou reiniciar.".into()))
                            }
                        }
                        _ => Err((false, "Ação inválida.".into())),
                    },
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_processes.".into())),
                }
            }
        }
        "remotedesk_list_workspaces" => {
            if !perms.files_read {
                Err((true, "Permissão 'filesRead' não concedida.".into()))
            } else {
                let ws = session.snapshot().map(|s| s.workspaces).unwrap_or_default();
                Ok(text_result(json!({ "workspaces": ws })))
            }
        }
        "remotedesk_list_directory" => {
            if !perms.files_read {
                Err((true, "Permissão 'filesRead' não concedida.".into()))
            } else {
                match serde_json::from_value::<ListDirArgs>(args) {
                    Ok(p) => match session.resolve_workspace(p.workspace_id.as_deref(), false) {
                        Ok(dir) => list_directory(&dir, p).map(text_result).map_err(|e| (false, e)),
                        Err(e) => Err((true, e)),
                    },
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_list_directory.".into())),
                }
            }
        }
        "remotedesk_read_file" => {
            if !perms.files_read {
                Err((true, "Permissão 'filesRead' não concedida.".into()))
            } else {
                match serde_json::from_value::<ReadFileArgs>(args) {
                    Ok(p) => match session.resolve_workspace(p.workspace_id.as_deref(), false) {
                        Ok(dir) => read_file(&dir, p).map(text_result).map_err(|e| (false, e)),
                        Err(e) => Err((true, e)),
                    },
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_read_file.".into())),
                }
            }
        }
        "remotedesk_write_file" => {
            if !perms.files_write {
                Err((true, "Permissão 'filesWrite' não concedida.".into()))
            } else {
                match serde_json::from_value::<WriteFileArgs>(args) {
                    Ok(p) => match session.resolve_workspace(p.workspace_id.as_deref(), true) {
                        Ok(dir) => write_file(Some(session), dir, p).await.map(text_result).map_err(|e| (false, e)),
                        Err(e) => Err((true, e)),
                    },
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_write_file.".into())),
                }
            }
        }
        "remotedesk_search_files" => {
            if !perms.files_read {
                Err((true, "Permissão 'filesRead' não concedida.".into()))
            } else {
                match serde_json::from_value::<SearchFilesArgs>(args) {
                    Ok(p) => match session.resolve_workspace(p.workspace_id.as_deref(), false) {
                        Ok(dir) => search_files(&dir, p).map(text_result).map_err(|e| (false, e)),
                        Err(e) => Err((true, e)),
                    },
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_search_files.".into())),
                }
            }
        }
        "remotedesk_apply_patch" => {
            if !perms.files_write {
                Err((true, "Permissão 'filesWrite' não concedida.".into()))
            } else {
                match serde_json::from_value::<ApplyPatchArgs>(args) {
                    Ok(p) => match session.resolve_workspace(p.workspace_id.as_deref(), true) {
                        Ok(dir) => apply_patch(Some(session), dir, p).await.map(text_result).map_err(|e| (false, e)),
                        Err(e) => Err((true, e)),
                    },
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_apply_patch.".into())),
                }
            }
        }
        "remotedesk_list_monitors" => {
            if !perms.screen_view { Err((true, "Permissão 'screenView' não concedida.".into())) }
            else { list_monitors(session).map(text_result).map_err(|e| (false, e)) }
        }
        "remotedesk_select_monitor" => {
            if !perms.screen_view { Err((true, "Permissão 'screenView' não concedida.".into())) }
            else {
                match serde_json::from_value::<SelectMonitorArgs>(args) {
                    Ok(p) => select_monitor(session, p).map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Informe monitorId válido.".into())),
                }
            }
        }
        "remotedesk_screenshot" => {
            if !perms.screen_view { Err((true, "Permissão 'screenView' não concedida.".into())) }
            else { capture_screenshot(session).map_err(|e| (false, e)) }
        }
        "remotedesk_capture_window" => {
            if !perms.screen_view { Err((true, "Permissão 'screenView' não concedida.".into())) }
            else {
                match serde_json::from_value::<HwndArgs>(args) {
                    Ok(p) => capture_window(session, p).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Informe hwnd válido.".into())),
                }
            }
        }
        "remotedesk_click" => {
            if !perms.screen_view || !perms.input_control { Err((true, "Permissões 'screenView' e 'inputControl' necessárias.".into())) }
            else { serde_json::from_value::<ClickArgs>(args).map_err(|_| (false, "Argumentos inválidos.".into())).and_then(|p| execute_click(session, p).map(text_result).map_err(|e| (false, e))) }
        }
        "remotedesk_drag" => {
            if !perms.screen_view || !perms.input_control { Err((true, "Permissões 'screenView' e 'inputControl' necessárias.".into())) }
            else { serde_json::from_value::<DragArgs>(args).map_err(|_| (false, "Argumentos inválidos.".into())).and_then(|p| execute_drag(session, p).map(text_result).map_err(|e| (false, e))) }
        }
        "remotedesk_scroll" => {
            if !perms.screen_view || !perms.input_control { Err((true, "Permissões 'screenView' e 'inputControl' necessárias.".into())) }
            else { serde_json::from_value::<ScrollArgs>(args).map_err(|_| (false, "Argumentos inválidos.".into())).and_then(|p| execute_scroll(session, p).map(text_result).map_err(|e| (false, e))) }
        }
        "remotedesk_type" => {
            if !perms.input_control { Err((true, "Permissão 'inputControl' não concedida.".into())) }
            else { serde_json::from_value::<TypeArgs>(args).map_err(|_| (false, "Informe o texto e, quando disponível, o hwnd da janela de destino.".into())).and_then(|p| execute_type(session, p).map(text_result).map_err(|e| (false, e))) }
        }
        "remotedesk_press_key" | "remotedesk_press_keys" => {
            if !perms.input_control {
                Err((true, "Permissão 'inputControl' não concedida.".into()))
            } else {
                let parsed = if name == "remotedesk_press_keys" {
                    serde_json::from_value::<PressKeysArgs>(args)
                        .map_err(|_| "Informe o hwnd e uma lista de teclas.".to_owned())
                        .and_then(PressKeyArgs::try_from)
                } else {
                    serde_json::from_value::<PressKeyArgs>(args)
                        .map_err(|_| "Informe a tecla e, quando disponível, o hwnd da janela de destino.".to_owned())
                };
                match parsed {
                    Ok(keys) => execute_press_key(session, keys).await.map(text_result).map_err(|error| {
                        keyboard_keys_sent = Some(error.keys_sent);
                        (false, error.message)
                    }),
                    Err(message) => Err((false, message)),
                }
            }
        }
        "remotedesk_list_apps" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' não concedida.".into())) }
            else { Ok(text_result(json!({ "apps": list_authorized_apps_catalog() }))) }
        }
        "remotedesk_execute" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' não concedida.".into())) }
            else {
                match serde_json::from_value::<ExecuteArgs>(args) {
                    Ok(p) => execute_catalog_operation(Some(session), p).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos para remotedesk_execute.".into())),
                }
            }
        }
        "remotedesk_list_windows" => {
            if !perms.screen_view && !perms.execute_catalog { Err((true, "Permissão 'screenView' ou 'executeCatalog' necessária.".into())) }
            else { list_windows().map(text_result).map_err(|e| (false, e)) }
        }
        "remotedesk_get_active_window" => {
            if !perms.screen_view && !perms.execute_catalog { Err((true, "Permissão 'screenView' ou 'executeCatalog' necessária.".into())) }
            else { get_active_window(session).map(text_result).map_err(|e| (false, e)) }
        }
        "remotedesk_focus_window" => {
            if !perms.screen_view || !perms.input_control { Err((true, "Permissões 'screenView' e 'inputControl' necessárias.".into())) }
            else {
                match serde_json::from_value::<HwndArgs>(args) {
                    Ok(p) => focus_window(session, p).await.map(text_result).map_err(|error| (false, error)),
                    Err(_) => Err((false, "Informe hwnd válido.".into())),
                }
            }
        }
        "remotedesk_minimize_window" => {
            if !perms.execute_catalog && !perms.input_control { Err((true, "Permissão 'executeCatalog' ou 'inputControl' necessária.".into())) }
            else { serde_json::from_value::<HwndArgs>(args).map_err(|_| (false, "Informe hwnd válido.".into())).and_then(|p| minimize_window(p).map(text_result).map_err(|e| (false, e))) }
        }
        "remotedesk_maximize_window" => {
            if !perms.execute_catalog && !perms.input_control { Err((true, "Permissão 'executeCatalog' ou 'inputControl' necessária.".into())) }
            else { serde_json::from_value::<HwndArgs>(args).map_err(|_| (false, "Informe hwnd válido.".into())).and_then(|p| maximize_window(p).map(text_result).map_err(|e| (false, e))) }
        }
        "remotedesk_move_window" => {
            if !perms.execute_catalog && !perms.input_control { Err((true, "Permissão 'executeCatalog' ou 'inputControl' necessária.".into())) }
            else { serde_json::from_value::<MoveWindowArgs>(args).map_err(|_| (false, "Argumentos inválidos para move_window.".into())).and_then(|p| move_window(session, p).map(text_result).map_err(|e| (false, e))) }
        }
        "remotedesk_git_status" => {
            if !perms.execute_catalog && !perms.files_read { Err((true, "Permissões de arquivo ou catálogo necessárias.".into())) }
            else {
                match serde_json::from_value::<GitStatusArgs>(args) {
                    Ok(p) => match session.resolve_workspace(p.workspace_id.as_deref(), false) {
                        Ok(dir) => git_status(&dir).await.map(text_result).map_err(|e| (false, e)),
                        Err(e) => Err((true, e)),
                    },
                    Err(_) => Err((false, "Argumentos inválidos.".into())),
                }
            }
        }
        "remotedesk_git_history" => {
            if !perms.files_read { Err((true, "Permissão 'filesRead' necessária.".into())) }
            else {
                match serde_json::from_value::<GitHistoryArgs>(args) {
                    Ok(p) => match session.resolve_workspace(p.workspace_id.as_deref(), false) {
                        Ok(dir) => git_history(&dir, p.limit).await.map(text_result).map_err(|e| (false, e)),
                        Err(e) => Err((true, e)),
                    },
                    Err(_) => Err((false, "Argumentos inválidos para consultar o histórico.".into())),
                }
            }
        }
        "remotedesk_git_diff_summary" => {
            if !perms.files_read { Err((true, "Permissão 'filesRead' necessária.".into())) }
            else {
                match serde_json::from_value::<GitDiffSummaryArgs>(args) {
                    Ok(p) => match session.resolve_workspace(p.workspace_id.as_deref(), false) {
                        Ok(dir) => git_diff_summary(&dir, p.staged).await.map(text_result).map_err(|e| (false, e)),
                        Err(e) => Err((true, e)),
                    },
                    Err(_) => Err((false, "Argumentos inválidos para consultar as alterações.".into())),
                }
            }
        }
        "remotedesk_run_tests" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' necessária.".into())) }
            else {
                match serde_json::from_value::<RunProjectArgs>(args) {
                    Ok(p) => match session.resolve_workspace(p.workspace_id.as_deref(), false) {
                        Ok(dir) => run_tests(&dir, &p.runner).await.map(text_result).map_err(|e| (false, e)),
                        Err(e) => Err((true, e)),
                    },
                    Err(_) => Err((false, "Argumentos inválidos.".into())),
                }
            }
        }
        "remotedesk_run_build" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' necessária.".into())) }
            else {
                match serde_json::from_value::<RunProjectArgs>(args) {
                    Ok(p) => match session.resolve_workspace(p.workspace_id.as_deref(), false) {
                        Ok(dir) => run_build(&dir, &p.runner).await.map(text_result).map_err(|e| (false, e)),
                        Err(e) => Err((true, e)),
                    },
                    Err(_) => Err((false, "Argumentos inválidos.".into())),
                }
            }
        }
        "remotedesk_browser_open" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' necessária.".into())) }
            else {
                match serde_json::from_value::<BrowserUrlArgs>(args) {
                    Ok(p) => run_browser_op(session, "open", Some(&p.url), p.tab_id.as_deref(), None, None, None).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Informe url válida.".into())),
                }
            }
        }
        "remotedesk_browser_navigate" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' necessária.".into())) }
            else {
                match serde_json::from_value::<BrowserUrlArgs>(args) {
                    Ok(p) => run_browser_op(session, "navigate", Some(&p.url), p.tab_id.as_deref(), None, None, None).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Informe url válida.".into())),
                }
            }
        }
        "remotedesk_browser_snapshot" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' necessária.".into())) }
            else {
                match serde_json::from_value::<BrowserTabArgs>(args) {
                    Ok(p) => run_browser_op(session, "snapshot", None, p.tab_id.as_deref(), None, None, None).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos.".into())),
                }
            }
        }
        "remotedesk_browser_click" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' necessária.".into())) }
            else {
                match serde_json::from_value::<BrowserClickArgs>(args) {
                    Ok(p) => run_browser_op(session, "click", None, p.tab_id.as_deref(), Some(&p.selector), None, None).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Informe selector CSS válido.".into())),
                }
            }
        }
        "remotedesk_browser_fill" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' necessária.".into())) }
            else {
                match serde_json::from_value::<BrowserFillArgs>(args) {
                    Ok(p) => run_browser_op(session, "fill", None, p.tab_id.as_deref(), Some(&p.selector), Some(&p.value), None).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Informe selector e value.".into())),
                }
            }
        }
        "remotedesk_browser_scroll" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' necessária.".into())) }
            else {
                match serde_json::from_value::<BrowserScrollArgs>(args) {
                    Ok(p) => run_browser_op(session, "scroll", None, p.tab_id.as_deref(), None, None, Some((p.x, p.y))).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos.".into())),
                }
            }
        }
        "remotedesk_browser_get_text" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' necessária.".into())) }
            else {
                match serde_json::from_value::<BrowserTabArgs>(args) {
                    Ok(p) => run_browser_op(session, "text", None, p.tab_id.as_deref(), None, None, None).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos.".into())),
                }
            }
        }
        "remotedesk_browser_close_tab" => {
            if !perms.execute_catalog { Err((true, "Permissão 'executeCatalog' necessária.".into())) }
            else {
                match serde_json::from_value::<BrowserTabArgs>(args.clone()) {
                    Ok(p) => run_browser_op(session, "close", None, p.tab_id.as_deref(), None, None, None).await.map(text_result).map_err(|e| (false, e)),
                    Err(_) => Err((false, "Argumentos inválidos.".into())),
                }
            }
        }
        "remotedesk_control_state" => Ok(text_result(session.agent_control_state_json())),
        "remotedesk_pause_control" => session
            .agent_pause_control(intent_text.as_deref().unwrap_or("Pausando controle"))
            .map(text_result)
            .map_err(|e| (false, e)),
        "remotedesk_resume_control" => session
            .agent_resume_control()
            .map(text_result)
            .map_err(|e| (true, e)),
        _ => return Err((-32602, "Unknown tool")),
    };

    if needs_intent {
        let (lifecycle, note) = match &outcome {
            Ok(_) => (crate::mcp_control_state::OperationLifecycle::Succeeded, None),
            Err((true, msg)) => (crate::mcp_control_state::OperationLifecycle::Denied, Some(msg.clone())),
            Err((false, msg)) => (crate::mcp_control_state::OperationLifecycle::Failed, Some(msg.clone())),
        };
        session.end_operation(lifecycle, note);
        if let Some(mid) = monitor_id {
            if matches!(name, "remotedesk_click" | "remotedesk_drag" | "remotedesk_scroll") {
                if let Some(snap) = session.snapshot().and_then(|s| s.selected_monitor) {
                    if let (Some(x), Some(y)) = (pulse_xy.0, pulse_xy.1) {
                        let px = snap.x + ((x / 1280.0).clamp(0.0, 1.0) * f64::from(snap.width)) as i32;
                        let py = snap.y + ((y / 720.0).clamp(0.0, 1.0) * f64::from(snap.height)) as i32;
                        session.pulse_cursor(mid, px, py, &pulse_xy.2);
                    }
                }
            }
        }
    }
    let elapsed_ms = op_started.elapsed().as_millis() as u64;
    match outcome {
        Ok(result) => {
            diagnose("OK");
            audit.record_detailed(
                &corr,
                name,
                AuditOutcome::Succeeded,
                &identity,
                "ok",
                intent_text.as_deref(),
                factual_text.as_deref(),
                monitor_id,
                Some(elapsed_ms),
            );
            Ok(result)
        }
        Err((denied, message)) => {
            diagnose(classify_error(denied, &message).0);
            audit.record_detailed(
                &corr,
                name,
                if denied { AuditOutcome::Denied } else { AuditOutcome::Failed },
                &identity,
                &message,
                intent_text.as_deref(),
                factual_text.as_deref(),
                monitor_id,
                Some(elapsed_ms),
            );
            Ok(error_result(&corr, denied, &message, keyboard_keys_sent))
        }
    }
}
