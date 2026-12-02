use crate::relay_client::RelayState;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Manager,
};

const TRAY_ID: &str = "session-safety";
const SHOW_ID: &str = "show-main";
const STOP_ID: &str = "stop-session";
const EXIT_ID: &str = "safe-exit";

#[derive(Debug, PartialEq, Eq)]
enum Action {
    Show,
    Stop,
    Exit,
    Ignore,
}

fn action(id: &str) -> Action {
    match id {
        SHOW_ID => Action::Show,
        STOP_ID => Action::Stop,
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

fn safe_exit(app: &AppHandle) {
    app.state::<crate::mcp_local::LocalMcp>().stop();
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
    let menu = Menu::with_items(app, &[&show, &stop, &exit])?;
    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))?;
    let builder = TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .menu(&menu)
        .tooltip("Domus RemoteDesk — sem sessão remota")
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match action(event.id().as_ref()) {
            Action::Show => show_main(app),
            Action::Stop => {
                app.state::<crate::mcp_local::LocalMcp>().stop();
                app.state::<RelayState>().stop_for_request(None);
                set_status(
                    app,
                    "Domus RemoteDesk — encerrando canal e operações nativas",
                );
            }
            Action::Exit => safe_exit(app),
            Action::Ignore => {}
        })
        .on_tray_icon_event(|tray, event| {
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
        assert_eq!(action(EXIT_ID), Action::Exit);
        assert_eq!(action("other"), Action::Ignore);
    }
}
