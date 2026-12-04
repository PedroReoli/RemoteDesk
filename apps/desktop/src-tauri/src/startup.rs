//! Startup is observable, and IPC remains closed until both durable stores are loaded.
use serde::Serialize;
use std::{sync::{OnceLock, atomic::{AtomicU8, Ordering}}, time::Instant};
use tauri::{Emitter, Manager};

const STATUS_EVENT: &str = "remotedesk-startup-status";

#[derive(Default)]
pub struct StartupState(AtomicU8);
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Pending,
    Ready,
    Blocked,
}
impl StartupState {
    pub fn status(&self) -> Status {
        match self.0.load(Ordering::Acquire) {
            1 => Status::Ready,
            2 => Status::Blocked,
            _ => Status::Pending,
        }
    }
    fn finish(&self, success: bool) {
        let _ = self.0.compare_exchange(
            0,
            if success { 1 } else { 2 },
            Ordering::Release,
            Ordering::Relaxed,
        );
    }
    pub fn allows(&self, command: &str) -> bool {
        matches!(
            command,
            "get_startup_status" | "close_relay" | "close_native_session" | "release_session_input"
        ) || self.status() == Status::Ready
    }
}

#[tauri::command]
pub async fn get_startup_status(state: tauri::State<'_, StartupState>) -> Result<Status, ()> {
    Ok(state.status())
}

#[tauri::command]
pub async fn mark_main_view_ready(
    window: tauri::WebviewWindow,
    view_commit_ms: u32,
    view_paint_ms: u32,
) {
    static REPORTED: OnceLock<()> = OnceLock::new();
    if window.label() == "main" && view_commit_ms <= view_paint_ms && REPORTED.set(()).is_ok() {
        eprintln!(
            "[startup] main-view-paint-reported elapsed_ms={} webview_commit_ms={} webview_paint_ms={}",
            elapsed_ms(), view_commit_ms, view_paint_ms,
        );
    }
}

pub fn marker(stage: &'static str) {
    // Deliberately no paths, IPC arguments, identities, tokens or captured content.
    eprintln!("[startup] {stage} elapsed_ms={}", elapsed_ms());
}

fn elapsed_ms() -> u128 {
    static FIRST_MARKER: OnceLock<Instant> = OnceLock::new();
    FIRST_MARKER.get_or_init(Instant::now).elapsed().as_millis()
}

pub fn initialize(app: &tauri::AppHandle, root: std::path::PathBuf) {
    let handle = app.clone();
    let worker = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = tauri::async_runtime::spawn_blocking(move || {
            let consent = worker.state::<crate::host_consent::ConsentState>();
            marker("loading-revocations");
            tauri::async_runtime::block_on(
                consent.initialize_storage(root.join("host-revocations")),
            )?;
            marker("loading-audit");
            consent.initialize_audit_storage(root.join("native-audit-outbox"))
        })
        .await;
        let success = matches!(result, Ok(Ok(())));
        handle.state::<StartupState>().finish(success);
        marker(if success {
            "protection-ready"
        } else {
            "protection-blocked"
        });
        let _ = handle.emit_to("main", STATUS_EVENT, ());
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pending_and_failed_initialization_never_allow_identity_or_io_commands() {
        let state = StartupState::default();
        for name in [
            "restore_support_host",
            "review_host_request",
            "connect_support_host",
            "start_native_session",
            "send_session_input",
            "check_for_app_update",
        ] {
            assert!(!state.allows(name));
        }
        assert!(state.allows("get_startup_status"));
        assert!(state.allows("close_relay"));
        state.finish(false);
        state.finish(true);
        assert_eq!(state.status(), Status::Blocked);
        assert!(!state.allows("start_native_session"));
    }
    #[test]
    fn successful_initialization_opens_dispatch_only_once() {
        let state = StartupState::default();
        state.finish(true);
        state.finish(false);
        assert_eq!(state.status(), Status::Ready);
        assert!(state.allows("restore_support_host"));
    }
}
