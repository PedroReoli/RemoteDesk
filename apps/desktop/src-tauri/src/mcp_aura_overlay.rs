use crate::{mcp_control_state::{AuraSettings, ControlState}, native_lease::MonitorStamp};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

#[derive(Clone, Debug, PartialEq)]
pub struct CursorPulse {
    pub x: i32,
    pub y: i32,
    pub kind: String,
    pub monitor_id: u32,
    pub at: Instant,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct OverlayDesiredState {
    pub control_state: ControlState,
    pub monitors: Vec<MonitorStamp>,
    pub settings: AuraSettings,
    pub operation: Option<(String, String)>,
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
        operation: Option<(String, String)>,
    ) {
        if let Ok(mut guard) = self.desired.lock() {
            guard.control_state = control_state;
            guard.monitors = monitors;
            guard.settings = settings;
            guard.operation = operation;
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
        Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM},
        Graphics::Gdi::{
            CreateCompatibleDC, CreateDIBSection, CreateFontW, DeleteDC, DeleteObject, DrawTextW,
            SelectObject, SetBkMode, SetTextColor, AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO,
            BITMAPINFOHEADER, BI_RGB, BLENDFUNCTION, CLEARTYPE_QUALITY, DIB_RGB_COLORS, DT_END_ELLIPSIS,
            DT_LEFT, DT_NOPREFIX, DT_SINGLELINE, FW_BOLD, FW_NORMAL, TRANSPARENT,
        },
        System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId},
        UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetCursorPos, MsgWaitForMultipleObjects,
            PeekMessageW, RegisterClassW, SetWindowDisplayAffinity, ShowWindow, TranslateMessage,
            UpdateLayeredWindow, CS_HREDRAW, CS_VREDRAW, PM_REMOVE, QS_ALLINPUT, SW_HIDE,
            SW_SHOWNOACTIVATE, ULW_ALPHA, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
            WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
        },
    };

    const WDA_EXCLUDEFROMCAPTURE: u32 = 0x0000_0011;
    const PULSE_TTL: Duration = Duration::from_millis(550);
    const HUD_HEIGHT: i32 = 84;

    fn hud_position(mon: &MonitorStamp, settings: &AuraSettings, cursor: POINT) -> (i32, i32) {
        let width = mon.width as i32;
        let height = mon.height as i32;
        let hud_width = 340.min(width - 32);
        let margin = settings.thickness_px.clamp(2, 16) as i32 + 14;
        let top = margin;
        let bottom = (height - HUD_HEIGHT - margin - 48).max(16);
        let right = settings.bar_position.ends_with("-right");
        let x = if right { (width - hud_width - margin).max(16) } else { (width - hud_width) / 2 };
        let prefer_bottom = settings.bar_position.starts_with("bottom-");
        let y = if prefer_bottom { bottom } else { top };
        let cursor_x = cursor.x.saturating_sub(mon.x);
        let cursor_y = cursor.y.saturating_sub(mon.y);
        let near_hud = (0..width).contains(&cursor_x)
            && (0..height).contains(&cursor_y)
            && (x - 24..x + hud_width + 24).contains(&cursor_x)
            && (y - 24..y + HUD_HEIGHT + 24).contains(&cursor_y);
        (x, if near_hud { if prefer_bottom { top } else { bottom } } else { y })
    }

    #[test]
    fn hud_moves_away_from_pointer_on_a_monitor_with_negative_origin() {
        let monitor = MonitorStamp {
            id: 7, name: "Monitor".into(), x: -1920, y: 100, width: 1920, height: 1080,
        };
        let settings = AuraSettings::default();
        let preferred = hud_position(&monitor, &settings, POINT { x: 0, y: 0 });
        let near = POINT { x: monitor.x + preferred.0 + 12, y: monitor.y + preferred.1 };
        let moved = hud_position(&monitor, &settings, near);
        assert_eq!(moved.0, preferred.0);
        assert!(moved.1 > preferred.1 + HUD_HEIGHT);
        assert_eq!(hud_position(&monitor, &settings, POINT { x: 0, y: 0 }), preferred);
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    fn state_meta(state: ControlState, settings: &AuraSettings) -> Option<((u8, u8, u8), &'static str)> {
        match state {
            ControlState::Active => Some((settings.active_rgb(), "Controle Ativo")),
            ControlState::Paused => Some(((250, 204, 21), "Pausado")),
            ControlState::AwaitingConfirmation => Some(((168, 85, 247), "Aguardando Confirmação")),
            ControlState::Stopping | ControlState::Terminated | ControlState::Error => {
                Some(((239, 68, 68), "Encerrando"))
            }
            ControlState::Idle | ControlState::Connected => None,
        }
    }

    fn paint_overlay(
        hwnd: HWND,
        mon: &MonitorStamp,
        rgb: (u8, u8, u8),
        state_label: &str,
        settings: &AuraSettings,
        operation: Option<&(String, String)>,
        pulse: Option<&CursorPulse>,
        hud_position: (i32, i32),
    ) {
        let w = mon.width as i32;
        let h = mon.height as i32;
        if w <= 0 || h <= 0 {
            return;
        }
        let mut pixels = vec![0u32; (w * h) as usize];
        let thick = settings.thickness_px.clamp(2, 16) as i32;
        let glow = thick + 10;
        let base_alpha = (settings.opacity * 255.0).clamp(30.0, 255.0);

        let set_px = |buf: &mut [u32], px: i32, py: i32, r: u8, g: u8, b: u8, a: f32| {
            if px < 0 || py < 0 || px >= w || py >= h {
                return;
            }
            let a_u8 = a.clamp(0.0, 255.0) as u32;
            let pr = (u32::from(r) * a_u8) / 255;
            let pg = (u32::from(g) * a_u8) / 255;
            let pb = (u32::from(b) * a_u8) / 255;
            let val = (a_u8 << 24) | (pr << 16) | (pg << 8) | pb;
            let idx = (py * w + px) as usize;
            if a_u8 > (buf[idx] >> 24) {
                buf[idx] = val;
            }
        };

        for d in 0..glow {
            let falloff = if d < thick {
                1.0
            } else {
                let t = 1.0 - (d - thick) as f32 / (glow - thick) as f32;
                t * t * 0.48
            };
            let a = base_alpha * falloff;
            for x in d..(w - d) {
                set_px(&mut pixels, x, d, rgb.0, rgb.1, rgb.2, a);
                set_px(&mut pixels, x, h - 1 - d, rgb.0, rgb.1, rgb.2, a);
            }
            for y in d..(h - d) {
                set_px(&mut pixels, d, y, rgb.0, rgb.1, rgb.2, a);
                set_px(&mut pixels, w - 1 - d, y, rgb.0, rgb.1, rgb.2, a);
            }
        }

        // Dynamic-Island-style compact floating HUD popup (340x84, rounded 22px)
        let hud_w = 340.min(w - 32);
        let hud_h = HUD_HEIGHT;
        let (hud_x, hud_y) = hud_position;
        let show_hud = settings.show_control_bar && hud_w > 220 && h > hud_y + hud_h + 20;
        if show_hud {
            let rad = 22i32;
            for py in hud_y..(hud_y + hud_h) {
                for px in hud_x..(hud_x + hud_w) {
                    let lx = px - hud_x;
                    let ly = py - hud_y;
                    let cx = if lx < rad { rad - lx } else if lx >= hud_w - rad { lx - (hud_w - rad - 1) } else { 0 };
                    let cy = if ly < rad { rad - ly } else if ly >= hud_h - rad { ly - (hud_h - rad - 1) } else { 0 };
                    if cx > 0 && cy > 0 && (cx * cx + cy * cy) > rad * rad {
                        continue;
                    }
                    let is_border = lx == 0 || lx == hud_w - 1 || ly == 0 || ly == hud_h - 1
                        || (cx > 0 && cy > 0 && (cx * cx + cy * cy) >= (rad - 1) * (rad - 1));
                    let idx = (py * w + px) as usize;
                    if is_border {
                        let a = 155u32;
                        let pr = (u32::from(rgb.0) * a) / 255;
                        let pg = (u32::from(rgb.1) * a) / 255;
                        let pb = (u32::from(rgb.2) * a) / 255;
                        pixels[idx] = (a << 24) | (pr << 16) | (pg << 8) | pb;
                    } else {
                        let a = 236u32;
                        let pr = (10 * a) / 255;
                        let pg = (16 * a) / 255;
                        let pb = (29 * a) / 255;
                        pixels[idx] = (a << 24) | (pr << 16) | (pg << 8) | pb;
                    }
                }
            }
        }

        if settings.cursor_indicator {
            if let Some(p) = pulse {
                if p.monitor_id == mon.id {
                    let age = p.at.elapsed().as_secs_f32() / PULSE_TTL.as_secs_f32();
                    if age < 1.0 {
                        let cx = p.x - mon.x;
                        let cy = p.y - mon.y;
                        let radius = if settings.animation { 12.0 + age * 18.0 } else { 14.0 };
                        let ring_rgb = if p.kind.contains("right") { (192, 132, 252) } else { rgb };
                        let ring_alpha = if settings.animation { (1.0 - age) * 230.0 } else { 200.0 };
                        let r_max = (radius + 4.0) as i32;
                        for dy in -r_max..=r_max {
                            for dx in -r_max..=r_max {
                                let dist = ((dx * dx + dy * dy) as f32).sqrt();
                                let diff = (dist - radius).abs();
                                if diff < 3.0 {
                                    set_px(&mut pixels, cx + dx, cy + dy, ring_rgb.0, ring_rgb.1, ring_rgb.2, ring_alpha * (1.0 - diff / 3.0));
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

                if show_hud {
                    SetBkMode(hdc, TRANSPARENT as i32);
                    let font_face: Vec<u16> = "Segoe UI\0".encode_utf16().collect();
                    let font_hdr = CreateFontW(-12, 0, 0, 0, FW_NORMAL as i32, 0, 0, 0, 1, 0, 0, CLEARTYPE_QUALITY as u32, 0, font_face.as_ptr());
                    let font_intent = CreateFontW(-14, 0, 0, 0, FW_BOLD as i32, 0, 0, 0, 1, 0, 0, CLEARTYPE_QUALITY as u32, 0, font_face.as_ptr());
                    let font_keys = CreateFontW(-11, 0, 0, 0, FW_NORMAL as i32, 0, 0, 0, 1, 0, 0, CLEARTYPE_QUALITY as u32, 0, font_face.as_ptr());

                    let hdr = format!("DOMUS · {state_label}");
                    let intent_line = match operation {
                        Some((intent, _)) => intent.clone(),
                        None => "Supervisão pronta".to_owned(),
                    };
                    let keys_line = "Pausar e encerrar na aba Agentes > Aura e atalhos";

                    let mut r1 = RECT { left: hud_x + 16, top: hud_y + 10, right: hud_x + hud_w - 16, bottom: hud_y + 26 };
                    let mut r2 = RECT { left: hud_x + 16, top: hud_y + 30, right: hud_x + hud_w - 16, bottom: hud_y + 52 };
                    let mut r3 = RECT { left: hud_x + 16, top: hud_y + 56, right: hud_x + hud_w - 16, bottom: hud_y + 74 };
                    let w1: Vec<u16> = hdr.encode_utf16().collect();
                    let w2: Vec<u16> = intent_line.encode_utf16().collect();
                    let w3: Vec<u16> = keys_line.encode_utf16().collect();

                    let old_font = SelectObject(hdc, font_hdr);
                    SetTextColor(hdc, 0x0094_A3B8);
                    DrawTextW(hdc, w1.as_ptr(), w1.len() as i32, &mut r1, DT_LEFT | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);

                    SelectObject(hdc, font_intent);
                    SetTextColor(hdc, 0x00F8_FAFC);
                    DrawTextW(hdc, w2.as_ptr(), w2.len() as i32, &mut r2, DT_LEFT | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);

                    SelectObject(hdc, font_keys);
                    SetTextColor(hdc, 0x00CB_D5E1);
                    DrawTextW(hdc, w3.as_ptr(), w3.len() as i32, &mut r3, DT_LEFT | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX);

                    SelectObject(hdc, old_font);
                    DeleteObject(font_hdr);
                    DeleteObject(font_intent);
                    DeleteObject(font_keys);

                    let ptr = bits.cast::<u32>();
                    for py in (hud_y + 2)..(hud_y + hud_h - 2) {
                        for px in (hud_x + 6)..(hud_x + hud_w - 6) {
                            let idx = (py * w + px) as usize;
                            let px_val = *ptr.add(idx);
                            if (px_val >> 24) == 0 {
                                *ptr.add(idx) = 0xFF00_0000 | (px_val & 0x00FF_FFFF);
                            }
                        }
                    }
                }

                let mut dst_pos = POINT { x: mon.x, y: mon.y };
                let mut src_pos = POINT { x: 0, y: 0 };
                let mut size = SIZE { cx: w, cy: h };
                let blend = BLENDFUNCTION {
                    BlendOp: AC_SRC_OVER as u8,
                    BlendFlags: 0,
                    SourceConstantAlpha: 255,
                    AlphaFormat: AC_SRC_ALPHA as u8,
                };
                UpdateLayeredWindow(hwnd, std::ptr::null_mut(), &mut dst_pos, &mut size, hdc, &mut src_pos, 0, &blend, ULW_ALPHA);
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
        let mut last_rendered: Option<OverlayDesiredState> = None;
        let mut last_positions = HashMap::new();
        let mut last_had_pulse = false;

        loop {
            let snapshot = desired.lock().map(|g| g.clone()).unwrap_or_default();
            let active_pulse = snapshot.pulse.as_ref().filter(|p| p.at.elapsed() < PULSE_TTL);
            let meta = if snapshot.settings.enabled {
                state_meta(snapshot.control_state, &snapshot.settings)
            } else {
                None
            };

            let visible_ids: Vec<u32> = if meta.is_some() {
                snapshot.monitors.iter().filter(|m| !snapshot.settings.excluded_monitors.contains(&m.id)).map(|m| m.id).collect()
            } else {
                Vec::new()
            };

            let recording_changed = last_rendered.as_ref().is_some_and(|previous| {
                previous.settings.show_in_recordings != snapshot.settings.show_in_recordings
            });
            windows.retain(|id, &mut hwnd| {
                if recording_changed || !visible_ids.contains(id) {
                    unsafe {
                        ShowWindow(hwnd, SW_HIDE);
                        DestroyWindow(hwnd);
                    }
                    false
                } else {
                    true
                }
            });

            let has_pulse = active_pulse.is_some();
            let animate_pulse = has_pulse && snapshot.settings.animation;
            let mut cursor = POINT { x: i32::MIN, y: i32::MIN };
            if !visible_ids.is_empty() && snapshot.settings.show_control_bar {
                unsafe { GetCursorPos(&mut cursor) };
            }
            let positions: HashMap<_, _> = snapshot.monitors.iter()
                .filter(|mon| visible_ids.contains(&mon.id) && snapshot.settings.show_control_bar)
                .map(|mon| (mon.id, hud_position(mon, &snapshot.settings, cursor)))
                .collect();
            let needs_repaint = animate_pulse || has_pulse != last_had_pulse || positions != last_positions
                || last_rendered.as_ref() != Some(&snapshot);
            if needs_repaint {
                if let Some((color, label)) = meta {
                    for mon in &snapshot.monitors {
                        if !visible_ids.contains(&mon.id) {
                            continue;
                        }
                        let hwnd = *windows.entry(mon.id).or_insert_with(|| unsafe {
                            let w = CreateWindowExW(
                                WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE,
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
                                if !snapshot.settings.show_in_recordings {
                                    SetWindowDisplayAffinity(w, WDA_EXCLUDEFROMCAPTURE);
                                }
                                ShowWindow(w, SW_SHOWNOACTIVATE);
                            }
                            w
                        });
                        if !hwnd.is_null() {
                            paint_overlay(hwnd, mon, color, label, &snapshot.settings, snapshot.operation.as_ref(), active_pulse, positions.get(&mon.id).copied().unwrap_or_default());
                        }
                    }
                }
                last_rendered = Some(snapshot);
                last_positions = positions;
            }
            last_had_pulse = has_pulse;

            let timeout_ms = if animate_pulse { 60 } else if visible_ids.is_empty() { 1000 } else { 100 };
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
