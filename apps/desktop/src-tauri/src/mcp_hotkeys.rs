use crate::mcp_agent_session::AgentSessionManager;
use std::sync::{Arc, Mutex};

#[derive(Clone, Default)]
pub struct HotkeyController {
    session: Arc<Mutex<Option<Arc<AgentSessionManager>>>>,
    status: Arc<Mutex<Option<HotkeyStatus>>>,
}

#[derive(Clone, Copy, serde::Serialize)]
pub struct HotkeyStatus {
    pub pause: bool,
    pub stop: bool,
}

impl HotkeyController {
    pub fn start() -> Self {
        let ctrl = Self::default();
        #[cfg(windows)]
        {
            let session = ctrl.session.clone();
            let status = ctrl.status.clone();
            let _ = std::thread::Builder::new()
                .name("domus-emergency-hotkeys".into())
                .spawn(move || win32::run_hotkey_loop(session, status));
        }
        ctrl
    }

    pub fn bind_session(&self, session: Option<Arc<AgentSessionManager>>) {
        if let Ok(mut guard) = self.session.lock() {
            *guard = session;
        }
    }

    pub fn status(&self) -> Option<HotkeyStatus> {
        self.status.lock().ok().and_then(|status| *status)
    }
}

#[cfg(windows)]
mod win32 {
    use super::*;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::UI::{
        Input::KeyboardAndMouse::{
            GetLastInputInfo, RegisterHotKey, LASTINPUTINFO, MOD_ALT,
            MOD_CONTROL, MOD_NOREPEAT, VK_ESCAPE, VK_SPACE,
        },
        WindowsAndMessaging::{DispatchMessageW, PeekMessageW, TranslateMessage, PM_REMOVE, WM_HOTKEY},
    };

    const HK_PAUSE_GLOBAL: i32 = 1;
    const HK_STOP_GLOBAL: i32 = 2;

    fn last_input_tick() -> u32 {
        let mut lii = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if unsafe { GetLastInputInfo(&mut lii) } != 0 {
            lii.dwTime
        } else {
            0
        }
    }

    fn foreground_is_own_process() -> bool {
        let hwnd = unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow() };
        if hwnd.is_null() {
            return false;
        }
        let mut pid = 0u32;
        unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(hwnd, &mut pid) };
        pid == std::process::id()
    }

    pub fn run_hotkey_loop(
        session_slot: Arc<Mutex<Option<Arc<AgentSessionManager>>>>,
        status: Arc<Mutex<Option<HotkeyStatus>>>,
    ) {
        let register = |id, key| unsafe {
            RegisterHotKey(std::ptr::null_mut(), id, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, key) != 0
        };
        if let Ok(mut current) = status.lock() {
            *current = Some(HotkeyStatus {
                pause: register(HK_PAUSE_GLOBAL, VK_SPACE as u32),
                stop: register(HK_STOP_GLOBAL, VK_ESCAPE as u32),
            });
        }

        let mut prev_input_tick = last_input_tick();

        loop {
            let session = session_slot.lock().ok().and_then(|guard| guard.clone());

            unsafe {
                let mut msg = std::mem::zeroed();
                while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                    if msg.message == WM_HOTKEY {
                        if let Some(mgr) = session_slot.lock().ok().and_then(|g| g.clone()) {
                            match msg.wParam as i32 {
                                HK_PAUSE_GLOBAL => mgr.toggle_pause_by_hotkey(),
                                HK_STOP_GLOBAL => mgr.emergency_terminate("Atalho de emergência"),
                                _ => {}
                            }
                        }
                    }
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            }

            // Human Priority Mode: only auto-pause during active/recent AI operation, never while configuring DOMUS.
            let current_tick = last_input_tick();
            if current_tick != 0 && current_tick != prev_input_tick {
                prev_input_tick = current_tick;
                if let Some(mgr) = session {
                    if mgr.settings().human_priority_mode
                        && mgr.is_visual_active()
                        && mgr.has_recent_agent_activity()
                        && !foreground_is_own_process()
                        && !mgr.within_agent_input_grace(Instant::now())
                    {
                        mgr.pause_by_human_priority();
                    }
                }
            }

            std::thread::sleep(Duration::from_millis(120));
        }
    }
}
