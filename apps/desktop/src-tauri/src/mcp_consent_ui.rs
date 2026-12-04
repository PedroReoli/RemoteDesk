use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::oneshot;

const CONSENT_TIMEOUT: Duration = Duration::from_secs(45);
const AUTOSTART_REG_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
const AUTOSTART_VALUE_NAME: &str = "DomusRemoteDesk";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsentPromptData {
    pub id: String,
    pub title: String,
    pub summary: String,
    pub details: String,
}

struct PendingPrompt {
    data: ConsentPromptData,
    tx: oneshot::Sender<bool>,
}

#[derive(Default)]
pub struct ConsentPromptManager {
    app: Mutex<Option<AppHandle>>,
    pending: Mutex<HashMap<String, PendingPrompt>>,
}

impl ConsentPromptManager {
    pub fn set_app_handle(&self, handle: AppHandle) {
        if let Ok(mut guard) = self.app.lock() {
            *guard = Some(handle);
        }
    }

    pub fn app_handle(&self) -> Option<AppHandle> {
        self.app.lock().ok().and_then(|g| g.clone())
    }
}

pub fn new_prompt_id() -> String {
    crate::mcp_agent_session::random_token_id("cns_")
}

pub async fn request_styled_consent(
    manager: Option<&Arc<ConsentPromptManager>>,
    title: &str,
    summary: &str,
    details: &str,
) -> bool {
    let Some(mgr) = manager else {
        return fallback_dialog(title, summary, details).await;
    };
    let Some(app) = mgr.app_handle() else {
        return fallback_dialog(title, summary, details).await;
    };

    let id = new_prompt_id();
    let (tx, rx) = oneshot::channel::<bool>();
    let data = ConsentPromptData {
        id: id.clone(),
        title: title.to_owned(),
        summary: summary.to_owned(),
        details: details.to_owned(),
    };
    {
        let Ok(mut map) = mgr.pending.lock() else {
            return false;
        };
        map.insert(id.clone(), PendingPrompt { data, tx });
    }

    let label = format!("consent-{id}");
    let url = WebviewUrl::App(format!("index.html?consent={id}").into());
    let built = WebviewWindowBuilder::new(&app, &label, url)
        .title(title)
        .inner_size(480.0, 390.0)
        .resizable(false)
        .always_on_top(true)
        .center()
        .focused(true)
        .build();

    let window = match built {
        Ok(window) => window,
        Err(_) => {
            if let Ok(mut map) = mgr.pending.lock() { map.remove(&id); }
            return fallback_dialog(title, summary, details).await;
        }
    };
    let pending_manager = mgr.clone();
    let prompt_id = id.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed) {
            if let Ok(mut pending) = pending_manager.pending.lock() {
                pending.remove(&prompt_id);
            }
        }
    });

    let approved = match tokio::time::timeout(CONSENT_TIMEOUT, rx).await {
        Ok(Ok(val)) => val,
        _ => false,
    };

    if let Ok(mut map) = mgr.pending.lock() {
        map.remove(&id);
    }
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.close();
    }
    approved
}

async fn fallback_dialog(title: &str, summary: &str, details: &str) -> bool {
    let t = title.to_owned();
    let body = if details.is_empty() {
        summary.to_owned()
    } else {
        format!("{summary}\n\n{details}")
    };
    tokio::task::spawn_blocking(move || {
        crate::mcp_agent_session::confirm_windows_dialog(&t, &body)
    })
    .await
    .unwrap_or(false)
}

#[tauri::command]
pub fn get_consent_prompt(
    state: tauri::State<'_, Arc<ConsentPromptManager>>,
    window: tauri::WebviewWindow,
    id: String,
) -> Option<ConsentPromptData> {
    if window.label().strip_prefix("consent-") != Some(id.as_str()) { return None; }
    state
        .pending
        .lock()
        .ok()?
        .get(&id)
        .map(|entry| entry.data.clone())
}

#[tauri::command]
pub fn resolve_consent_prompt(
    state: tauri::State<'_, Arc<ConsentPromptManager>>,
    window: tauri::WebviewWindow,
    id: String,
    approved: bool,
) {
    if window.label().strip_prefix("consent-") != Some(id.as_str()) { return; }
    if let Ok(mut map) = state.pending.lock() {
        if let Some(entry) = map.remove(&id) {
            let _ = entry.tx.send(approved);
        }
    }
}

#[cfg(windows)]
#[tauri::command]
pub async fn get_windows_autostart() -> Result<bool, String> {
    tokio::task::spawn_blocking(|| {
        use std::ptr::null_mut;
        use windows_sys::Win32::{
            Foundation::{ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND, ERROR_SUCCESS},
            System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_NOEXPAND, RRF_RT_ANY},
        };
        let subkey: Vec<_> = AUTOSTART_REG_KEY.trim_start_matches("HKCU\\")
            .encode_utf16()
            .chain([0])
            .collect();
        let value: Vec<_> = AUTOSTART_VALUE_NAME.encode_utf16().chain([0]).collect();
        let mut size = 0;
        let result = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                subkey.as_ptr(),
                value.as_ptr(),
                RRF_RT_ANY | RRF_NOEXPAND,
                null_mut(),
                null_mut(),
                &mut size,
            )
        };
        match result {
            ERROR_SUCCESS => Ok(true),
            ERROR_FILE_NOT_FOUND | ERROR_PATH_NOT_FOUND => Ok(false),
            _ => Err("Não foi possível consultar a inicialização automática do Windows.".to_owned()),
        }
    })
    .await
    .map_err(|_| "Falha ao consultar a inicialização automática.".to_owned())?
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn get_windows_autostart() -> Result<bool, String> {
    Ok(false)
}

#[cfg(windows)]
#[tauri::command]
pub async fn set_windows_autostart(enabled: bool) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || write_windows_autostart(enabled))
        .await
        .map_err(|_| "Falha ao alterar a inicialização automática.".to_owned())?
}

#[cfg(windows)]
fn write_windows_autostart(enabled: bool) -> Result<bool, String> {
    if enabled {
        let exe = std::env::current_exe()
            .map_err(|_| "Não foi possível localizar o executável do RemoteDesk.".to_owned())?;
        let quoted = format!("\"{}\"", exe.to_string_lossy());
        let status = std::process::Command::new("reg.exe")
            .args([
                "add",
                AUTOSTART_REG_KEY,
                "/v",
                AUTOSTART_VALUE_NAME,
                "/t",
                "REG_SZ",
                "/d",
                &quoted,
                "/f",
            ])
            .status()
            .map_err(|_| "Falha ao registrar inicialização automática no Windows.".to_owned())?;
        if !status.success() {
            return Err("Windows recusou gravar a inicialização automática.".to_owned());
        }
        Ok(true)
    } else {
        let status = std::process::Command::new("reg.exe")
            .args(["delete", AUTOSTART_REG_KEY, "/v", AUTOSTART_VALUE_NAME, "/f"])
            .status()
            .map_err(|_| "Falha ao desativar a inicialização automática no Windows.".to_owned())?;
        if status.success() {
            Ok(false)
        } else {
            Err("Windows recusou desativar a inicialização automática.".to_owned())
        }
    }
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn set_windows_autostart(_enabled: bool) -> Result<bool, String> {
    Err("Inicialização automática exige Windows.".to_owned())
}
