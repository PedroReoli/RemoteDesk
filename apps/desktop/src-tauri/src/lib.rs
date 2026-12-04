mod agent_confirmation;
mod agent_identity;
mod agent_pairing;
pub mod auto_updater;
pub mod capture;
mod host_consent;
mod mcp_agent_ipc;
mod mcp_agent_session;
mod mcp_app_catalog;
mod mcp_audit;
mod mcp_aura_overlay;
mod mcp_builtin_oauth;
mod mcp_consent_ui;
mod mcp_control_bridge;
mod mcp_control_state;
mod mcp_diagnostics;
mod mcp_hotkeys;
mod mcp_intent;
mod mcp_local;
mod mcp_oauth;
mod mcp_oauth_store;
mod mcp_resume;
mod mcp_tool_dispatch;
mod mcp_tool_schemas;
mod mcp_tools_browser;
mod mcp_tools_dev;
mod mcp_tools_execute;
mod mcp_tools_files;
mod mcp_tools_input;
mod mcp_tools_screen;
mod mcp_tools_system;
mod mcp_tools_windows;
#[cfg(windows)]
mod mcp_export;
#[cfg(windows)]
mod mcp_tunnel;
#[cfg(windows)]
mod windows_shell;
pub mod input;
#[cfg(windows)]
mod invite_link;
pub mod ipc;
mod relay_client;
mod relay_wire;
mod revocation_store;
mod revocation_sync;
mod safety_tray;
mod startup;
// Codecs validate authenticated data; native capture/input remain separately gated.
mod encrypted_session;
mod mutual_handshake;
mod mutual_pin;
mod native_audit_store;
mod native_commands;
mod native_device;
mod native_lease;
mod native_monitor;
mod native_pointer;
mod native_session;
mod operator_identity;
mod operator_store;
mod session_cipher;
#[allow(dead_code)]
mod session_frames;
#[allow(dead_code)]
mod session_input;
mod session_pipeline;
mod support_host;
mod support_operator;

use ipc::commands;
use tauri::Manager;

pub fn run() {
    #[cfg(windows)]
    windows_shell::identify_process();
    startup::marker("process-entered");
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

    let state =
        commands::AppState::new().expect("Falha ao inicializar estado global do Domus RemoteDesk");
    startup::marker("building-runtime");

    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .manage(invite_link::PendingInvite::default());
    #[cfg(windows)]
    let builder = auto_updater::installer::configure(builder);
    let consent_prompts = std::sync::Arc::new(mcp_consent_ui::ConsentPromptManager::default());
    builder
        .manage(state)
        .manage(startup::StartupState::default())
        .manage(agent_pairing::PairingState::default())
        .manage(consent_prompts.clone())
        .manage(mcp_local::LocalMcp::with_consent_ui(consent_prompts.clone()))
        .manage(host_consent::ConsentState::default())
        .manage(relay_client::RelayState::default())
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            let relay = window.app_handle().state::<relay_client::RelayState>();
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let mcp = window.state::<mcp_local::LocalMcp>();
                mcp.on_main_window_close();
                safety_tray::update_mcp_status(window.app_handle(), mcp.status());
                relay.stop_for_request(None);
                api.prevent_close();
                let window = window.clone();
                let relay = relay.inner().clone();
                // Give the serialized worker time to release its pressed keys/buttons.
                // A stuck native driver must not silently disappear with the UI.
                tauri::async_runtime::spawn(async move {
                    for _ in 0..100 {
                        if relay.io_idle() {
                            let _ = window.hide();
                            return;
                        }
                        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
                    }
                    relay.shutdown_timeout();
                    safety_tray::set_status(
                        window.app_handle(),
                        "Domus RemoteDesk — limpeza nativa incompleta; janela mantida aberta",
                    );
                });
            } else if matches!(event, tauri::WindowEvent::Destroyed) {
                window.state::<mcp_local::LocalMcp>().stop();
                safety_tray::update_mcp_status(window.app_handle(), mcp_local::PairingStatus::Off);
                relay.stop_for_request(None);
            }
        })
        .on_page_load(|_, _| startup::marker("page-load"))
        .invoke_handler(|invoke| {
            if !invoke
                .message
                .webview_ref()
                .state::<startup::StartupState>()
                .allows(invoke.message.command())
            {
                invoke
                    .resolver
                    .reject("Proteção local inicializando ou indisponível; acesso bloqueado.");
                return true;
            }
            let handler: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
                startup::get_startup_status,
                startup::mark_main_view_ready,
                commands::get_system_status,
                commands::list_monitors,
                commands::stop_capture,
                support_host::prepare_support_host,
                support_host::restore_support_host,
                support_host::support_host_call,
                support_host::connect_support_host,
                #[cfg(windows)]
                invite_link::take_support_invite,
                support_operator::support_operator_login,
                support_operator::support_operator_call,
                support_operator::connect_support_operator,
                agent_pairing::accept_agent_invitation,
                agent_pairing::prepare_agent_identity,
                agent_pairing::authenticate_agent,
                agent_pairing::clear_agent_auth,
                mcp_local::mcp_local_start,
                mcp_local::mcp_pc_start,
                mcp_local::mcp_pc_web_url,
                mcp_local::mcp_pc_approval_available,
                mcp_local::mcp_pc_approval_code,
                mcp_local::mcp_local_status,
                mcp_local::mcp_local_config,
                mcp_local::mcp_local_stop,
                mcp_local::mcp_set_keep_in_tray,
                mcp_local::mcp_forget_resume,
                mcp_agent_ipc::mcp_agent_session_snapshot,
                mcp_agent_ipc::mcp_agent_audit_log,
                mcp_agent_ipc::mcp_agent_clear_audit,
                mcp_agent_ipc::mcp_agent_diagnostics,
                mcp_agent_ipc::mcp_agent_add_workspace,
                mcp_agent_ipc::mcp_agent_remove_workspace,
                mcp_agent_ipc::mcp_agent_pause_control,
                mcp_agent_ipc::mcp_agent_resume_control,
                mcp_agent_ipc::mcp_agent_revoke_session,
                mcp_agent_ipc::mcp_agent_grant_permissions,
                mcp_agent_ipc::mcp_agent_set_monitor_authorization,
                mcp_agent_ipc::mcp_agent_set_duration,
                mcp_agent_ipc::mcp_agent_control_bar_snapshot,
                mcp_agent_ipc::mcp_agent_update_aura_settings,
                mcp_agent_ipc::mcp_agent_hotkey_status,
                mcp_agent_ipc::mcp_apps_list_catalog,
                mcp_agent_ipc::mcp_apps_pick_and_add,
                mcp_agent_ipc::mcp_apps_remove_custom,
                mcp_agent_ipc::mcp_apps_toggle_custom,
                mcp_consent_ui::get_consent_prompt,
                mcp_consent_ui::resolve_consent_prompt,
                mcp_consent_ui::get_windows_autostart,
                mcp_consent_ui::set_windows_autostart,
                #[cfg(windows)]
                mcp_export::export_mcp_file,
                #[cfg(windows)]
                mcp_local::mcp_tunnel_start,
                #[cfg(windows)]
                mcp_local::mcp_tunnel_status,
                #[cfg(windows)]
                windows_shell::open_tunnel_page,
                operator_identity::register_operator_identity,
                operator_identity::revoke_operator_identity,
                operator_identity::operator_identity_status,
                host_consent::list_host_requests,
                host_consent::review_host_request,
                host_consent::revoke_host_request,
                host_consent::host_consent_status,
                host_consent::reconcile_host_revocations,
                relay_client::connect_agent_mutual_relay,
                relay_client::connect_operator_mutual_relay,
                relay_client::relay_status,
                relay_client::close_relay,
                relay_client::send_relay_signal,
                native_commands::start_native_session,
                native_commands::open_session_view,
                native_commands::close_native_session,
                native_commands::send_session_input,
                native_commands::release_session_input,
                native_commands::pause_native_control,
                auto_updater::check_for_app_update,
                #[cfg(windows)]
                auto_updater::installer::install_app_update,
            ];
            handler(invoke)
        })
        .setup(move |app| {
            startup::marker("window-created-setup-entered");
            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/128x128.png"))?;
                window.set_icon(icon)?;
                windows_shell::apply_window_icon(&window)?;
            }
            safety_tray::install(app)?;
            consent_prompts.set_app_handle(app.handle().clone());
            #[cfg(windows)]
            invite_link::install(app.handle());
            startup::marker("tray-ready");
            startup::initialize(app.handle(), app.path().app_local_data_dir()?);
            startup::marker("setup-returned");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Erro ao executar aplicação Domus RemoteDesk");
}
