use crate::mcp_local::{LocalMcp, PairingStatus};
use crate::relay_client::RelayState;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Manager,
};

const TRAY_ID: &str = "session-safety";
const SHOW_ID: &str = "show-main";
const STOP_ID: &str = "stop-session";
const STOP_MCP_ID: &str = "stop-mcp";
const EXIT_ID: &str = "safe-exit";

struct McpMenu {
    status: MenuItem<tauri::Wry>,
    stop: MenuItem<tauri::Wry>,
    running: AtomicBool,
}

#[derive(Debug, PartialEq, Eq)]
enum Action {
    Show,
    Stop,
    StopMcp,
    Exit,
    Ignore,
}

fn action(id: &str) -> Action {
    match id {
        SHOW_ID => Action::Show,
        STOP_ID => Action::Stop,
        STOP_MCP_ID => Action::StopMcp,
        EXIT_ID => Action::Exit,
        _ => Action::Ignore,
    }
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub(crate) fn set_status(app: &AppHandle, message: &str) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(message));
    }
}

pub(crate) fn update_mcp_status(app: &AppHandle, status: PairingStatus) {
    if let Some(menu) = app.try_state::<McpMenu>() {
        let running = status != PairingStatus::Off;
        if menu.running.swap(running, Ordering::AcqRel) == running {
            return;
        }
        let _ = menu.status.set_text(if running {
            "MCP: Ligado"
        } else {
            "MCP: Desligado"
        });
        let _ = menu.stop.set_enabled(running);
    }
}

fn stop_mcp(app: &AppHandle) {
    let mcp = app.state::<LocalMcp>();
    let forgotten = mcp.forget_resume();
    mcp.stop();
    update_mcp_status(app, PairingStatus::Off);
    if forgotten.is_err() {
        set_status(app, "Domus RemoteDesk — falha ao apagar autorização guardada");
        show_main(app);
    }
}

fn safe_exit(app: &AppHandle) {
    let stopped = app.state::<LocalMcp>().stop_for_exit();
    update_mcp_status(app, PairingStatus::Off);
    if stopped.is_err() {
        set_status(app, "Domus RemoteDesk — falha ao salvar autorização; aplicativo mantido aberto");
        show_main(app);
        return;
    }
    let relay = app.state::<RelayState>().inner().clone();
    relay.stop_for_request(None);
    set_status(app, "Domus RemoteDesk — encerrando sessão com segurança");
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        for _ in 0..100 {
            if relay.io_idle() {
                handle.exit(0);
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        relay.shutdown_timeout();
        set_status(
            &handle,
            "Domus RemoteDesk — limpeza nativa incompleta; aplicativo mantido aberto",
        );
        show_main(&handle);
    });
}

pub(crate) fn install(app: &mut App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, SHOW_ID, "Abrir Domus RemoteDesk", true, None::<&str>)?;
    let stop = MenuItem::with_id(
        app,
        STOP_ID,
        "Encerrar canal e operações nativas",
        true,
        None::<&str>,
    )?;
    let exit = MenuItem::with_id(app, EXIT_ID, "Sair com segurança", true, None::<&str>)?;
    let status = MenuItem::with_id(app, "mcp-status", "MCP: Desligado", false, None::<&str>)?;
    let stop_agent = MenuItem::with_id(
        app,
        STOP_MCP_ID,
        "Desligar servidor MCP",
        false,
        None::<&str>,
    )?;
    let menu = Menu::with_items(app, &[&show, &status, &stop_agent, &stop, &exit])?;
    app.manage(McpMenu {
        status,
        stop: stop_agent,
        running: AtomicBool::new(false),
    });
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))?;
    let builder = TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .menu(&menu)
        .tooltip("Domus RemoteDesk — sem sessão remota")
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match action(event.id().as_ref()) {
            Action::Show => show_main(app),
            Action::Stop => {
                stop_mcp(app);
                app.state::<RelayState>().stop_for_request(None);
                set_status(
                    app,
                    "Domus RemoteDesk — encerrando canal e operações nativas",
                );
            }
            Action::StopMcp => stop_mcp(app),
            Action::Exit => safe_exit(app),
            Action::Ignore => {}
        })
        .on_tray_icon_event(|tray, event| {
            let app = tray.app_handle();
            update_mcp_status(app, app.state::<LocalMcp>().status());
            if matches!(
                event,
                TrayIconEvent::DoubleClick {
                    button: MouseButton::Left,
                    ..
                }
            ) {
                show_main(tray.app_handle());
            }
        });
    builder.build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tray_actions_are_explicit_and_unknown_ids_do_nothing() {
        assert_eq!(action(SHOW_ID), Action::Show);
        assert_eq!(action(STOP_ID), Action::Stop);
        assert_eq!(action(STOP_MCP_ID), Action::StopMcp);
        assert_eq!(action("mcp-status"), Action::Ignore);
        assert_eq!(action(EXIT_ID), Action::Exit);
        assert_eq!(action("other"), Action::Ignore);
    }
}
