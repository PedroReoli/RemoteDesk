use crate::mcp_agent_session::AgentSessionManager;
use std::sync::{Arc, Mutex};

#[cfg(windows)]
pub(crate) fn physical_input_epoch() -> Option<u64> {
    win32::physical_input_epoch()
}

#[cfg(not(windows))]
pub(crate) fn physical_input_epoch() -> Option<u64> { None }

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
            let _ = std::thread::Builder::new()
                .name("domus-physical-input".into())
                .spawn(win32::observe_physical_input);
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
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::time::{Duration, Instant};
    use windows_sys::Win32::{
        Foundation::{LPARAM, LRESULT, WPARAM},
        System::LibraryLoader::GetModuleHandleW,
        UI::{
        Input::KeyboardAndMouse::{
            GetLastInputInfo, RegisterHotKey, LASTINPUTINFO, MOD_ALT,
            MOD_CONTROL, MOD_NOREPEAT, VK_ESCAPE, VK_SPACE,
        },
        WindowsAndMessaging::{
            CallNextHookEx, DispatchMessageW, GetMessageW, PeekMessageW, SetWindowsHookExW, TranslateMessage,
            UnhookWindowsHookEx, KBDLLHOOKSTRUCT, LLKHF_INJECTED, LLMHF_INJECTED, MSLLHOOKSTRUCT,
            PM_REMOVE, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_HOTKEY,
        },
        },
    };

    const HK_PAUSE_GLOBAL: i32 = 1;
    const HK_STOP_GLOBAL: i32 = 2;
    // The hooks retain only a counter. Key codes and cursor positions are never read.
    static PHYSICAL_EPOCH: AtomicU64 = AtomicU64::new(0);
    static INPUT_HOOKS_READY: AtomicBool = AtomicBool::new(false);

    pub(super) fn physical_input_epoch() -> Option<u64> {
        INPUT_HOOKS_READY.load(Ordering::Acquire).then(|| PHYSICAL_EPOCH.load(Ordering::Acquire))
    }

    unsafe extern "system" fn observe_keyboard(code: i32, event: WPARAM, data: LPARAM) -> LRESULT {
        if code == 0 && data != 0 && unsafe { (*(data as *const KBDLLHOOKSTRUCT)).flags } & LLKHF_INJECTED == 0 {
            PHYSICAL_EPOCH.fetch_add(1, Ordering::Release);
        }
        unsafe { CallNextHookEx(std::ptr::null_mut(), code, event, data) }
    }

    unsafe extern "system" fn observe_mouse(code: i32, event: WPARAM, data: LPARAM) -> LRESULT {
        if code == 0 && data != 0 && unsafe { (*(data as *const MSLLHOOKSTRUCT)).flags } & LLMHF_INJECTED == 0 {
            PHYSICAL_EPOCH.fetch_add(1, Ordering::Release);
        }
        unsafe { CallNextHookEx(std::ptr::null_mut(), code, event, data) }
    }

    pub(super) fn observe_physical_input() {
        let module = unsafe { GetModuleHandleW(std::ptr::null()) };
        let keyboard = unsafe { SetWindowsHookExW(WH_KEYBOARD_LL, Some(observe_keyboard), module, 0) };
        let mouse = unsafe { SetWindowsHookExW(WH_MOUSE_LL, Some(observe_mouse), module, 0) };
        if !keyboard.is_null() && !mouse.is_null() {
            INPUT_HOOKS_READY.store(true, Ordering::Release);
            unsafe {
                let mut msg = std::mem::zeroed();
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                    DispatchMessageW(&msg);
                }
            }
            INPUT_HOOKS_READY.store(false, Ordering::Release);
        }
        if !keyboard.is_null() { unsafe { UnhookWindowsHookEx(keyboard) }; }
        if !mouse.is_null() { unsafe { UnhookWindowsHookEx(mouse) }; }
    }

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
        let mut prev_epoch = physical_input_epoch();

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
            let epoch = physical_input_epoch();
            let physical_input = epoch != prev_epoch;
            let recent_input = current_tick != 0 && current_tick != prev_input_tick;
            prev_epoch = epoch;
            prev_input_tick = current_tick;
            if physical_input || (epoch.is_none() && recent_input) {
                if let Some(mgr) = session {
                    if mgr.settings().human_priority_mode
                        && mgr.is_visual_active()
                        && mgr.has_recent_agent_activity()
                        && !foreground_is_own_process()
                        && (physical_input || !mgr.within_agent_input_grace(Instant::now()))
                    {
                        mgr.pause_by_human_priority();
                    }
                }
            }

            std::thread::sleep(Duration::from_millis(if epoch.is_some() { 25 } else { 120 }));
        }
    }
}
