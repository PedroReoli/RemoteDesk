use crate::{mcp_control_state::{AuraSettings, ControlState}, native_lease::MonitorStamp};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

#[derive(Clone, Debug)]
pub struct CursorPulse {
    pub x: i32,
    pub y: i32,
    pub kind: String,
    pub monitor_id: u32,
    pub at: Instant,
}

#[derive(Clone, Debug, Default)]
pub struct OverlayDesiredState {
    pub control_state: ControlState,
    pub monitors: Vec<MonitorStamp>,
    pub settings: AuraSettings,
    pub pulse: Option<CursorPulse>,
}

#[derive(Clone, Default)]
pub struct AuraOverlayHandle {
    desired: Arc<Mutex<OverlayDesiredState>>,
    #[cfg(windows)]
    thread_id: Arc<Mutex<u32>>,
}

impl AuraOverlayHandle {
    pub fn start() -> Self {
        let handle = Self::default();
        #[cfg(windows)]
        {
            let desired = handle.desired.clone();
            let tid_slot = handle.thread_id.clone();
            let _ = std::thread::Builder::new()
                .name("domus-aura-overlay".into())
                .spawn(move || win32::run_overlay_loop(desired, tid_slot));
        }
        handle
    }

    pub fn update(
        &self,
        control_state: ControlState,
        monitors: Vec<MonitorStamp>,
        settings: AuraSettings,
    ) {
        if let Ok(mut guard) = self.desired.lock() {
            guard.control_state = control_state;
            guard.monitors = monitors;
            guard.settings = settings;
        }
        self.wake();
    }

    pub fn pulse_cursor(&self, monitor_id: u32, x: i32, y: i32, kind: &str) {
        if let Ok(mut guard) = self.desired.lock() {
            guard.pulse = Some(CursorPulse {
                x,
                y,
                kind: kind.to_owned(),
                monitor_id,
                at: Instant::now(),
            });
        }
        self.wake();
    }

    fn wake(&self) {
        #[cfg(windows)]
        if let Ok(tid) = self.thread_id.lock() {
            if *tid != 0 {
                unsafe {
                    windows_sys::Win32::UI::WindowsAndMessaging::PostThreadMessageW(
                        *tid,
                        windows_sys::Win32::UI::WindowsAndMessaging::WM_APP + 1,
                        0,
                        0,
                    );
                }
            }
        }
    }
}

#[cfg(windows)]
mod win32 {
    use super::*;
    use std::collections::HashMap;
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, SIZE, WPARAM},
        Graphics::Gdi::{
            CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, SelectObject,
            AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, BLENDFUNCTION,
            DIB_RGB_COLORS,
        },
        System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId},
        UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, MsgWaitForMultipleObjects,
            PeekMessageW, RegisterClassW, SetWindowDisplayAffinity, ShowWindow, TranslateMessage,
            UpdateLayeredWindow, CS_HREDRAW, CS_VREDRAW, PM_REMOVE, QS_ALLINPUT, SW_HIDE,
            SW_SHOWNOACTIVATE, ULW_ALPHA, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
            WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
        },
    };

    const WDA_EXCLUDEFROMCAPTURE: u32 = 0x0000_0011;
    const PULSE_TTL: Duration = Duration::from_millis(550);

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    fn state_rgb(state: ControlState, settings: &AuraSettings) -> Option<(u8, u8, u8)> {
        match state {
            ControlState::Active => Some(settings.active_rgb()),
            ControlState::Paused => Some((250, 204, 21)),
            ControlState::AwaitingConfirmation => Some((168, 85, 247)),
            ControlState::Stopping | ControlState::Terminated | ControlState::Error => {
                Some((239, 68, 68))
            }
            ControlState::Idle | ControlState::Connected => None,
        }
    }

    fn paint_overlay(
        hwnd: HWND,
        mon: &MonitorStamp,
        rgb: (u8, u8, u8),
        settings: &AuraSettings,
        phase: f32,
        pulse: Option<&CursorPulse>,
    ) {
        let w = mon.width as i32;
        let h = mon.height as i32;
        if w <= 0 || h <= 0 {
            return;
        }
        let mut pixels = vec![0u32; (w * h) as usize];
        let thick = settings.thickness_px.clamp(2, 16) as i32;
        let glow = thick + 8;
        let anim_mul = if settings.animation {
            0.78 + 0.22 * phase.sin()
        } else {
            1.0
        };
        let base_alpha = (settings.opacity * anim_mul * 255.0).clamp(20.0, 255.0);

        let mut set_px = |px: i32, py: i32, r: u8, g: u8, b: u8, a: f32| {
            if px < 0 || py < 0 || px >= w || py >= h {
                return;
            }
            let a_u8 = a.clamp(0.0, 255.0) as u32;
            let pr = (u32::from(r) * a_u8) / 255;
            let pg = (u32::from(g) * a_u8) / 255;
            let pb = (u32::from(b) * a_u8) / 255;
            let val = (a_u8 << 24) | (pr << 16) | (pg << 8) | pb;
            let idx = (py * w + px) as usize;
            if a_u8 > (pixels[idx] >> 24) {
                pixels[idx] = val;
            }
        };

        // Top & bottom border bands
        for d in 0..glow {
            let falloff = if d < thick {
                1.0
            } else {
                let t = 1.0 - (d - thick) as f32 / (glow - thick) as f32;
                t * t * 0.55
            };
            let a = base_alpha * falloff;
            for x in d..(w - d) {
                set_px(x, d, rgb.0, rgb.1, rgb.2, a);
                set_px(x, h - 1 - d, rgb.0, rgb.1, rgb.2, a);
            }
            for y in d..(h - d) {
                set_px(d, y, rgb.0, rgb.1, rgb.2, a);
                set_px(w - 1 - d, y, rgb.0, rgb.1, rgb.2, a);
            }
        }

        // Transient visual cursor indicator
        if settings.cursor_indicator {
            if let Some(p) = pulse {
                if p.monitor_id == mon.id {
                    let age = p.at.elapsed().as_secs_f32() / PULSE_TTL.as_secs_f32();
                    if age < 1.0 {
                        let cx = p.x - mon.x;
                        let cy = p.y - mon.y;
                        let radius = 12.0 + age * 18.0;
                        let ring_rgb = if p.kind.contains("right") {
                            (192, 132, 252)
                        } else {
                            rgb
                        };
                        let ring_alpha = (1.0 - age) * 230.0;
                        let r_max = (radius + 4.0) as i32;
                        for dy in -r_max..=r_max {
                            for dx in -r_max..=r_max {
                                let dist = ((dx * dx + dy * dy) as f32).sqrt();
                                let diff = (dist - radius).abs();
                                if diff < 3.0 {
                                    set_px(cx + dx, cy + dy, ring_rgb.0, ring_rgb.1, ring_rgb.2, ring_alpha * (1.0 - diff / 3.0));
                                }
                            }
                        }
                    }
                }
            }
        }

        unsafe {
            let hdc = CreateCompatibleDC(std::ptr::null_mut());
            if hdc.is_null() {
                return;
            }
            let bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB,
                    biSizeImage: 0,
                    biXPelsPerMeter: 0,
                    biYPelsPerMeter: 0,
                    biClrUsed: 0,
                    biClrImportant: 0,
                },
                bmiColors: [Default::default()],
            };
            let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
            let hbm = CreateDIBSection(hdc, &bmi, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
            if !hbm.is_null() && !bits.is_null() {
                std::ptr::copy_nonoverlapping(pixels.as_ptr(), bits.cast::<u32>(), pixels.len());
                let old = SelectObject(hdc, hbm);
                let mut dst_pos = POINT { x: mon.x, y: mon.y };
                let mut src_pos = POINT { x: 0, y: 0 };
                let mut size = SIZE { cx: w, cy: h };
                let blend = BLENDFUNCTION {
                    BlendOp: AC_SRC_OVER as u8,
                    BlendFlags: 0,
                    SourceConstantAlpha: 255,
                    AlphaFormat: AC_SRC_ALPHA as u8,
                };
                UpdateLayeredWindow(
                    hwnd,
                    std::ptr::null_mut(),
                    &mut dst_pos,
                    &mut size,
                    hdc,
                    &mut src_pos,
                    0,
                    &blend,
                    ULW_ALPHA,
                );
                SelectObject(hdc, old);
                DeleteObject(hbm);
            }
            DeleteDC(hdc);
        }
    }

    pub fn run_overlay_loop(desired: Arc<Mutex<OverlayDesiredState>>, tid_slot: Arc<Mutex<u32>>) {
        if let Ok(mut tid) = tid_slot.lock() {
            *tid = unsafe { GetCurrentThreadId() };
        }
        let class_name: Vec<u16> = "DomusAuraOverlay\0".encode_utf16().collect();
        let hinstance = unsafe { GetModuleHandleW(std::ptr::null()) };
        let wc = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinstance,
            hIcon: std::ptr::null_mut(),
            hCursor: std::ptr::null_mut(),
            hbrBackground: std::ptr::null_mut(),
            lpszMenuName: std::ptr::null(),
            lpszClassName: class_name.as_ptr(),
        };
        unsafe { RegisterClassW(&wc) };

        let mut windows: HashMap<u32, HWND> = HashMap::new();
        let mut phase: f32 = 0.0;

        loop {
            let snapshot = desired.lock().map(|g| g.clone()).unwrap_or_default();
            let active_pulse = snapshot.pulse.as_ref().filter(|p| p.at.elapsed() < PULSE_TTL);
            let rgb = if snapshot.settings.enabled {
                state_rgb(snapshot.control_state, &snapshot.settings)
            } else {
                None
            };

            let visible_ids: Vec<u32> = if rgb.is_some() {
                snapshot
                    .monitors
                    .iter()
                    .filter(|m| !snapshot.settings.excluded_monitors.contains(&m.id))
                    .map(|m| m.id)
                    .collect()
            } else {
                Vec::new()
            };

            windows.retain(|id, &mut hwnd| {
                if !visible_ids.contains(id) {
                    unsafe {
                        ShowWindow(hwnd, SW_HIDE);
                        DestroyWindow(hwnd);
                    }
                    false
                } else {
                    true
                }
            });

            if let Some(color) = rgb {
                for mon in &snapshot.monitors {
                    if !visible_ids.contains(&mon.id) {
                        continue;
                    }
                    let hwnd = *windows.entry(mon.id).or_insert_with(|| unsafe {
                        let w = CreateWindowExW(
                            WS_EX_LAYERED
                                | WS_EX_TRANSPARENT
                                | WS_EX_TOOLWINDOW
                                | WS_EX_TOPMOST
                                | WS_EX_NOACTIVATE,
                            class_name.as_ptr(),
                            std::ptr::null(),
                            WS_POPUP,
                            mon.x,
                            mon.y,
                            mon.width as i32,
                            mon.height as i32,
                            std::ptr::null_mut(),
                            std::ptr::null_mut(),
                            hinstance,
                            std::ptr::null(),
                        );
                        if !w.is_null() {
                            SetWindowDisplayAffinity(w, WDA_EXCLUDEFROMCAPTURE);
                            ShowWindow(w, SW_SHOWNOACTIVATE);
                        }
                        w
                    });
                    if !hwnd.is_null() {
                        paint_overlay(hwnd, mon, color, &snapshot.settings, phase, active_pulse);
                    }
                }
            }

            let animating = rgb.is_some()
                && (snapshot.settings.animation && matches!(snapshot.control_state, ControlState::Active | ControlState::AwaitingConfirmation)
                    || active_pulse.is_some());
            let timeout_ms = if animating {
                phase = (phase + 0.35) % (std::f32::consts::TAU);
                85
            } else {
                1000
            };

            unsafe {
                let mut msg = std::mem::zeroed();
                while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
                MsgWaitForMultipleObjects(0, std::ptr::null(), 0, timeout_ms, QS_ALLINPUT);
            }
        }
    }
}
