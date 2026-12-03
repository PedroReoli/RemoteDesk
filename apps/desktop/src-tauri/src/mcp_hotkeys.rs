use crate::mcp_agent_session::AgentSessionManager;
use std::sync::{Arc, Mutex};

#[derive(Clone, Default)]
pub struct HotkeyController {
    session: Arc<Mutex<Option<Arc<AgentSessionManager>>>>,
    simple_enabled: Arc<Mutex<bool>>,
}

impl HotkeyController {
    pub fn start() -> Self {
        let ctrl = Self::default();
        #[cfg(windows)]
        {
            let session = ctrl.session.clone();
            let simple_enabled = ctrl.simple_enabled.clone();
            let _ = std::thread::Builder::new()
                .name("domus-emergency-hotkeys".into())
                .spawn(move || win32::run_hotkey_loop(session, simple_enabled));
        }
        ctrl
    }

    pub fn bind_session(&self, session: Option<Arc<AgentSessionManager>>) {
        if let Ok(mut guard) = self.session.lock() {
            *guard = session;
        }
    }

    pub fn set_simple_hotkeys(&self, enabled: bool) {
        if let Ok(mut guard) = self.simple_enabled.lock() {
            *guard = enabled;
        }
    }
}

#[cfg(windows)]
mod win32 {
    use super::*;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::UI::{
        Input::KeyboardAndMouse::{
            GetLastInputInfo, RegisterHotKey, UnregisterHotKey, LASTINPUTINFO, MOD_ALT,
            MOD_CONTROL, MOD_NOREPEAT, VK_ESCAPE, VK_SPACE,
        },
        WindowsAndMessaging::{DispatchMessageW, PeekMessageW, TranslateMessage, PM_REMOVE, WM_HOTKEY},
    };

    const HK_PAUSE_GLOBAL: i32 = 1;
    const HK_STOP_GLOBAL: i32 = 2;
    const HK_PAUSE_SIMPLE: i32 = 3;
    const HK_STOP_SIMPLE: i32 = 4;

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
        simple_enabled: Arc<Mutex<bool>>,
    ) {
        unsafe {
            RegisterHotKey(
                std::ptr::null_mut(),
                HK_PAUSE_GLOBAL,
                MOD_CONTROL | MOD_ALT | MOD_NOREPEAT,
                VK_SPACE as u32,
            );
            RegisterHotKey(
                std::ptr::null_mut(),
                HK_STOP_GLOBAL,
                MOD_CONTROL | MOD_ALT | MOD_NOREPEAT,
                VK_ESCAPE as u32,
            );
        }

        let mut simple_registered = false;
        let mut prev_input_tick = last_input_tick();

        loop {
            let want_simple = simple_enabled.lock().map(|g| *g).unwrap_or(false);
            let session = session_slot.lock().ok().and_then(|g| g.clone());
            let should_register_simple = want_simple && session.as_ref().is_some_and(|s| s.is_visual_active());

            if should_register_simple && !simple_registered {
                unsafe {
                    RegisterHotKey(std::ptr::null_mut(), HK_PAUSE_SIMPLE, MOD_NOREPEAT, VK_SPACE as u32);
                    RegisterHotKey(std::ptr::null_mut(), HK_STOP_SIMPLE, MOD_NOREPEAT, VK_ESCAPE as u32);
                }
                simple_registered = true;
            } else if !should_register_simple && simple_registered {
                unsafe {
                    UnregisterHotKey(std::ptr::null_mut(), HK_PAUSE_SIMPLE);
                    UnregisterHotKey(std::ptr::null_mut(), HK_STOP_SIMPLE);
                }
                simple_registered = false;
            }

            unsafe {
                let mut msg = std::mem::zeroed();
                while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                    if msg.message == WM_HOTKEY {
                        if let Some(mgr) = session_slot.lock().ok().and_then(|g| g.clone()) {
                            match msg.wParam as i32 {
                                HK_PAUSE_GLOBAL | HK_PAUSE_SIMPLE => mgr.toggle_pause_by_hotkey(),
                                HK_STOP_GLOBAL | HK_STOP_SIMPLE => mgr.emergency_terminate("Atalho de emergência"),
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
