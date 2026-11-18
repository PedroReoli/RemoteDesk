// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(debug_assertions)]
    {
        if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
            if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
                let dev_folder =
                    std::path::Path::new(&local_app_data).join("com.domus.remotedesk.dev");
                std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", dev_folder);
            }
        }
    }

    domus_remotedesk_lib::run();
}
