use crate::{
    mcp_agent_session::{
        build_agent_lease, AgentPermissions, AgentSessionSnapshot,
    },
    mcp_audit::AuditEntry,
    mcp_local::LocalMcp,
    native_monitor::exact_monitor,
};
use crate::native_lease::MonitorStamp;

#[tauri::command]
pub async fn mcp_agent_session_snapshot(
    state: tauri::State<'_, LocalMcp>,
) -> Result<Option<AgentSessionSnapshot>, String> {
    Ok(state.active_session().and_then(|(s, _)| s.snapshot()))
}

#[tauri::command]
pub async fn mcp_agent_audit_log(state: tauri::State<'_, LocalMcp>) -> Result<Vec<AuditEntry>, String> {
    Ok(state.audit_entries())
}

#[tauri::command]
pub fn mcp_agent_clear_audit(state: tauri::State<'_, LocalMcp>) {
    state.clear_audit();
}

#[tauri::command]
pub async fn mcp_agent_add_workspace(
    state: tauri::State<'_, LocalMcp>,
    window: tauri::Window,
    read_only: bool,
) -> Result<AgentSessionSnapshot, String> {
    let (session, _) = state
        .session_for_ui(true)
        .ok_or_else(|| "Conecte um cliente MCP antes de autorizar uma pasta.".to_owned())?;
    let picked = tokio::task::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_parent(&window)
            .set_title("Adicionar pasta autorizada (workspace) para o agente")
            .pick_folder()
    })
    .await
    .map_err(|_| "Falha ao abrir seletor de pasta.")?
    .ok_or_else(|| "Seleção de pasta cancelada.".to_owned())?;
    session.add_workspace(picked, read_only)
}

#[tauri::command]
pub fn mcp_agent_remove_workspace(
    state: tauri::State<'_, LocalMcp>,
    id: String,
) -> Result<AgentSessionSnapshot, String> {
    let (session, _) = state
        .active_session()
        .ok_or_else(|| "Servidor MCP inativo.".to_owned())?;
    session.remove_workspace(&id)
}

#[tauri::command]
pub fn mcp_agent_pause_control(
    state: tauri::State<'_, LocalMcp>,
) -> Result<AgentSessionSnapshot, String> {
    let (session, _) = state
        .active_session()
        .ok_or_else(|| "Servidor MCP inativo.".to_owned())?;
    session.pause_control()
}

#[tauri::command]
pub async fn mcp_agent_resume_control(
    state: tauri::State<'_, LocalMcp>,
) -> Result<AgentSessionSnapshot, String> {
    let (session, client_label) = state
        .active_session()
        .ok_or_else(|| "Servidor MCP inativo.".to_owned())?;
    let confirmed = session
        .confirm(
            "RemoteDesk: retomar controle do agente",
            &format!("Retomar o controle de mouse e teclado para {client_label}?"),
            "",
        )
        .await;
    if !confirmed {
        return Err("Retomada de controle recusada.".to_owned());
    }
    session.resume_control()
}

#[tauri::command]
pub async fn mcp_agent_revoke_session(state: tauri::State<'_, LocalMcp>) -> Result<(), ()> {
    if let Some((session, _)) = state.active_session() {
        session.revoke();
    }
    Ok(())
}

#[tauri::command]
pub async fn mcp_agent_grant_permissions(
    state: tauri::State<'_, LocalMcp>,
    permissions: AgentPermissions,
    all_monitors: bool,
    monitor_id: Option<u32>,
    monitor_ids: Option<Vec<u32>>,
) -> Result<AgentSessionSnapshot, String> {
    let (session, client_label) = state
        .session_for_ui(true)
        .ok_or_else(|| "Conecte um cliente MCP antes de autorizar o perfil.".to_owned())?;
    let (session_id, client) = session.with_session(|s| Ok((s.session_id.clone(), s.client.clone())))?;

    let mut stamps = Vec::new();
    let explicit_monitor_set = all_monitors || monitor_ids.is_some();
    if permissions.screen_view {
        let preferred = monitor_id.or_else(|| session.snapshot().and_then(|s| s.selected_monitor.map(|m| m.id)));
        stamps = tokio::task::spawn_blocking(move || permission_monitors(all_monitors, preferred, monitor_ids))
            .await.map_err(|_| "Falha ao validar os monitores.")??;
    }

    if permissions.input_control && !permissions.screen_view {
        return Err("O controle de entrada requer um monitor autorizado.".into());
    }
    if let Some(snapshot) = session.with_session(|s| {
        if s.session_id != session_id || s.client != client {
            return Err("O cliente MCP mudou. Autorize o perfil na sessão atual.".into());
        }
        let monitors_match = !permissions.screen_view || (s.lease.is_some()
            && s.selected_monitor.as_ref().is_some_and(|stamp| stamps.contains(stamp))
            && stamps.iter().all(|stamp| s.approved_monitors.contains(&stamp.id))
            && (!explicit_monitor_set || s.approved_monitors.len() == stamps.len()));
        Ok((s.permissions == permissions && monitors_match).then(|| s.snapshot()))
    })? {
        return Ok(snapshot);
    }
    let needs_native_confirm = permissions.system_info
        || permissions.processes_read
        || permissions.screen_view
        || permissions.input_control
        || permissions.files_read
        || permissions.files_write
        || permissions.processes_manage
        || permissions.execute_catalog;
    if needs_native_confirm {
        let mut caps = Vec::new();
        if permissions.system_info {
            caps.push("• Informações do sistema");
        }
        if permissions.processes_read {
            caps.push("• Listar processos");
        }
        if permissions.processes_manage {
            caps.push("• Encerrar/reiniciar aplicativos autorizados");
        }
        if permissions.files_read {
            caps.push("• Ler arquivos na pasta autorizada");
        }
        if permissions.files_write {
            caps.push("• Criar/editar arquivos na pasta autorizada");
        }
        if permissions.screen_view {
            caps.push("• Ver tela no monitor autorizado");
        }
        if permissions.input_control {
            caps.push("• Controlar mouse e teclado");
        }
        if permissions.execute_catalog {
            caps.push("• Executar catálogo administrativo aprovado");
            caps.push("• Abrir páginas e interagir no navegador isolado durante a sessão");
        }
        let summary = caps.join("\n");
        let monitors = stamps.iter()
            .map(|m| format!("\n• {} (ID {}, {}×{})", m.name, m.id, m.width, m.height))
            .collect::<String>();
        let folder_rule = if permissions.files_read {
            "\n\nArquivos ficam limitados às pastas que você autorizou separadamente."
        } else { "" };
        let monitor_rule = if stamps.is_empty() { "" } else { "\n\nMonitores autorizados nesta confirmação:" };
        let details = format!(
            "{summary}{monitor_rule}{monitors}{folder_rule}\n\nPause ou encerre o acesso a qualquer momento na aba Agentes."
        );
        let confirmed = session
            .confirm(
                "RemoteDesk: autorizar permissões do agente",
                &format!("Autorizar o cliente MCP ({client_label}) a usar as permissões selecionadas nesta sessão?"),
                &details,
            )
            .await;
        if !confirmed {
            return Err("Autorização recusada no Windows.".to_owned());
        }
    }

    let chosen_monitor = stamps.first().cloned();
    let approved_ids = explicit_monitor_set.then(|| stamps.iter().map(|stamp| stamp.id).collect());
    if !stamps.is_empty() {
        tokio::task::spawn_blocking(move || {
            for stamp in stamps {
                if exact_monitor(stamp.id)?.1 != stamp {
                    return Err("Um monitor mudou durante a confirmação. Tente novamente.".into());
                }
            }
            Ok::<_, String>(())
        }).await.map_err(|_| "Falha ao validar os monitores.")??;
    }
    let result = session.set_permissions_direct(permissions, None, chosen_monitor, approved_ids, Some((&session_id, &client)));
    if result.is_ok() { session.sync_overlay(); }
    result
}

fn permission_monitors(all_monitors: bool, preferred: Option<u32>, requested: Option<Vec<u32>>) -> Result<Vec<MonitorStamp>, String> {
    let monitors = xcap::Monitor::all().map_err(|_| "Não foi possível enumerar monitores.")?;
    let mut ids = monitors.iter().map(|monitor| monitor.id().map_err(|_| "Monitor sem identidade estável."))
        .collect::<Result<Vec<_>, _>>()?;
    ids.sort_unstable();
    ids.dedup();
    if !all_monitors {
        if let Some(requested) = &requested {
            ids.retain(|id| requested.contains(id));
        }
    }
    let focused = preferred.filter(|id| ids.contains(id)).or_else(|| {
        monitors.iter().find(|monitor| monitor.is_primary().unwrap_or(false))
            .and_then(|monitor| monitor.id().ok()).filter(|id| ids.contains(id))
    }).or_else(|| ids.first().copied()).ok_or("Nenhum monitor disponível.")?;
    let index = ids.iter().position(|&id| id == focused).ok_or("O monitor escolhido saiu da configuração atual.")?;
    ids.swap(0, index);
    if !all_monitors && requested.is_none() {
        ids.truncate(1);
    }
    ids.into_iter().map(|id| exact_monitor(id).map(|(_, stamp)| stamp)).collect()
}

async fn validate_selected_monitor(stamp: crate::native_lease::MonitorStamp) -> Result<(), String> {
    let same = tokio::task::spawn_blocking(move || exact_monitor(stamp.id).map(|(_, current)| current == stamp))
        .await.map_err(|_| "Falha ao validar monitor.")??;
    if same { Ok(()) } else { Err("Monitor mudou durante a confirmação. Selecione novamente.".into()) }
}

#[tauri::command]
pub async fn mcp_agent_set_monitor_authorization(
    state: tauri::State<'_, LocalMcp>,
    monitor_id: u32,
    authorized: bool,
    select: Option<bool>,
) -> Result<AgentSessionSnapshot, String> {
    let (session, client_label) = state
        .session_for_ui(true)
        .ok_or_else(|| "Conecte um cliente MCP antes de autorizar monitores.".to_owned())?;
    let (already_approved, allows_input) =
        session.with_session(|s| Ok((s.approved_monitors.contains(&monitor_id), s.permissions.input_control)))?;
    let stamp = if authorized {
        let st = tokio::task::spawn_blocking(move || exact_monitor(monitor_id).map(|(_, st)| st))
            .await
            .map_err(|_| "Falha ao validar monitor.".to_owned())??;
        Some(st)
    } else {
        None
    };
    if let Some(stamp) = &stamp {
        let scope = if allows_input { "veja e controle" } else { "veja" };
        if !already_approved && !session.confirm(
            "RemoteDesk: compartilhar monitor",
            &format!("Permitir que {client_label} {scope} o monitor {}?", stamp.name),
            "Você pode retirar essa autorização ou encerrar a sessão na aba Agentes.",
        ).await {
            return Err("Autorização de monitor recusada no Windows.".into());
        }
        if !already_approved { validate_selected_monitor(stamp.clone()).await?; }
    }
    let result = session.with_session(|s| {
        if authorized {
            let stamp = stamp.ok_or("Monitor indisponível.")?;
            if s.permissions.input_control != allows_input || (already_approved && !s.approved_monitors.contains(&stamp.id)) {
                return Err("As permissões mudaram. Selecione o monitor novamente.".into());
            }
            s.permissions.screen_view = true;
            if !s.approved_monitors.contains(&monitor_id) {
                s.approved_monitors.push(monitor_id);
            }
            if select.unwrap_or(false) || s.selected_monitor.is_none() {
                s.selected_monitor = Some(stamp.clone());
                s.generation += 1;
                s.release_device();
                s.lease = Some(build_agent_lease(
                    &s.session_id,
                    s.generation,
                    &s.client,
                    s.expires,
                    stamp,
                    s.permissions.input_control && !s.control_paused,
                )?);
            }
        } else {
            s.approved_monitors.retain(|&id| id != monitor_id);
            if s.selected_monitor.as_ref().is_some_and(|m| m.id == monitor_id) {
                let fallback = s
                    .approved_monitors
                    .iter()
                    .find_map(|&id| exact_monitor(id).ok().map(|(_, st)| st));
                s.generation += 1;
                s.release_device();
                if let Some(next_stamp) = fallback {
                    s.selected_monitor = Some(next_stamp.clone());
                    s.lease = Some(build_agent_lease(
                        &s.session_id,
                        s.generation,
                        &s.client,
                        s.expires,
                        next_stamp,
                        s.permissions.input_control && !s.control_paused,
                    )?);
                } else {
                    s.selected_monitor = None;
                }
            }
        }
        Ok(s.snapshot())
    });
    if result.is_ok() {
        session.sync_overlay();
    }
    result
}

#[tauri::command]
pub async fn mcp_agent_set_duration(
    state: tauri::State<'_, LocalMcp>,
    minutes: Option<u64>,
) -> Result<Option<AgentSessionSnapshot>, String> {
    if minutes.is_some_and(|value| !(1..=240).contains(&value)) {
        return Err("Escolha uma duração entre 1 e 240 minutos.".into());
    }
    state.set_duration_minutes(minutes)
}

#[tauri::command]
pub async fn mcp_agent_control_bar_snapshot(
    state: tauri::State<'_, LocalMcp>,
) -> Result<Option<crate::mcp_control_state::ControlBarSnapshot>, String> {
    Ok(state.active_session().map(|(s, _)| s.control_bar_snapshot()))
}

#[tauri::command]
pub fn mcp_agent_hotkey_status(
    state: tauri::State<'_, LocalMcp>,
) -> Option<crate::mcp_hotkeys::HotkeyStatus> {
    state.hotkeys.status()
}

#[tauri::command]
pub async fn mcp_agent_update_aura_settings(
    state: tauri::State<'_, LocalMcp>,
    settings: crate::mcp_control_state::AuraSettings,
) -> Result<Option<crate::mcp_control_state::ControlBarSnapshot>, String> {
    Ok(state.active_session().map(|(s, _)| s.update_aura_settings(settings)))
}

#[tauri::command]
pub async fn mcp_apps_list_catalog() -> Result<Vec<serde_json::Value>, String> {
    tokio::task::spawn_blocking(crate::mcp_tools_execute::list_authorized_apps_catalog)
        .await
        .map_err(|_| "Falha ao listar aplicativos.".to_owned())
}

#[tauri::command]
pub async fn mcp_apps_pick_and_add(
    window: tauri::Window,
) -> Result<crate::mcp_app_catalog::CustomAppEntry, String> {
    let picked = tokio::task::spawn_blocking(move || {
        rfd::FileDialog::new()
            .set_parent(&window)
            .set_title("Selecionar aplicativo (.exe) para autorizar")
            .add_filter("Aplicativos Windows", &["exe"])
            .pick_file()
    })
    .await
    .map_err(|_| "Falha ao abrir seletor de aplicativo.".to_owned())?;
    let path = picked.ok_or_else(|| "Seleção cancelada.".to_owned())?;
    let path_str = path.to_string_lossy().into_owned();
    let label = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Aplicativo")
        .to_owned();
    crate::mcp_app_catalog::add_custom_app(&label, &path_str)
}

#[tauri::command]
pub async fn mcp_apps_remove_custom(id: String) -> Result<(), String> {
    crate::mcp_app_catalog::remove_custom_app(&id)
}

#[tauri::command]
pub async fn mcp_apps_toggle_custom(id: String, authorized: bool) -> Result<(), String> {
    crate::mcp_app_catalog::toggle_custom_app(&id, authorized)
}
