pub mod capture;
pub mod input;
pub mod ipc;

use ipc::commands;
use tauri::Manager;

pub fn run() {
    let state = commands::AppState::new().expect("Falha ao inicializar estado global do Domus RemoteDesk");

    tauri::Builder::default()
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            commands::get_system_status,
            commands::list_monitors,
            commands::start_capture,
            commands::stop_capture,
            commands::inject_mouse,
            commands::inject_keyboard,
        ])
        .setup(|app| {
            #[cfg(debug_assertions)]
            {
                let _window = app.get_webview_window("main");
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Erro ao executar aplicação Domus RemoteDesk");
}
