use crate::mcp_agent_session::AgentSessionManager;
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{codecs::jpeg::JpegEncoder, imageops::FilterType, DynamicImage};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    pub hwnd: isize,
    pub pid: u32,
    pub title: String,
    pub window_kind: &'static str,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HwndArgs {
    pub hwnd: isize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveWindowArgs {
    pub hwnd: isize,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[cfg(windows)]
fn read_window_info(hwnd: windows_sys::Win32::Foundation::HWND) -> Option<WindowInfo> {
    use windows_sys::Win32::{
        Foundation::RECT,
        UI::WindowsAndMessaging::{
            GetWindowRect, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
            IsWindowVisible,
        },
    };
    if hwnd.is_null() || unsafe { IsWindowVisible(hwnd) } == 0 {
        return None;
    }
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
    if pid == 0 || pid == std::process::id() {
        return None;
    }
    let len = unsafe { GetWindowTextLengthW(hwnd) };
    if len <= 0 {
        return None;
    }
    let mut buf = vec![0u16; (len as usize) + 1];
    let copied = unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
    if copied <= 0 {
        return None;
    }
    let title = String::from_utf16_lossy(&buf[..copied as usize]).trim().to_owned();
    if title.is_empty() {
        return None;
    }
    let mut rect = RECT::default();
    if unsafe { GetWindowRect(hwnd, &mut rect) } == 0 {
        return None;
    }
    let width = rect.right - rect.left;
    let height = rect.bottom - rect.top;
    if width <= 0 || height <= 0 {
        return None;
    }
    Some(WindowInfo {
        hwnd: hwnd as isize,
        pid,
        title,
        window_kind: window_kind(hwnd),
        x: rect.left,
        y: rect.top,
        width,
        height,
    })
}

#[cfg(windows)]
fn window_kind(hwnd: windows_sys::Win32::Foundation::HWND) -> &'static str {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetClassNameW;
    let mut class = [0u16; 64];
    let length = unsafe { GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32) };
    if length > 0 && String::from_utf16_lossy(&class[..length as usize]) == "ApplicationFrameWindow" {
        "applicationFrame"
    } else {
        "desktopWindow"
    }
}

#[cfg(windows)]
pub fn list_windows() -> Result<Value, String> {
    use windows_sys::Win32::Foundation::{HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::EnumWindows;

    unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> i32 {
        let list = &mut *(lparam as *mut Vec<WindowInfo>);
        if let Some(info) = read_window_info(hwnd) {
            list.push(info);
        }
        1
    }

    let mut items: Vec<WindowInfo> = Vec::new();
    let ptr = (&mut items as *mut Vec<WindowInfo>) as LPARAM;
    unsafe { EnumWindows(Some(enum_cb), ptr) };
    items.truncate(100);
    Ok(json!({ "count": items.len(), "windows": items }))
}

#[cfg(not(windows))]
pub fn list_windows() -> Result<Value, String> {
    Ok(json!({ "count": 0, "windows": [] }))
}

#[cfg(windows)]
pub fn get_active_window(session: &AgentSessionManager) -> Result<Value, String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    session.with_session(|state| {
        state.keyboard_target = None;
        let hwnd = unsafe { GetForegroundWindow() };
        let info = read_window_info(hwnd).ok_or_else(|| {
            "Nenhuma janela externa visível em foco (pode ser o próprio RemoteDesk ou desktop seguro)."
                .to_owned()
        })?;
        state.keyboard_target = Some((info.hwnd, info.pid));
        Ok(json!({ "window": info }))
    })
}

#[cfg(not(windows))]
pub fn get_active_window(_: &AgentSessionManager) -> Result<Value, String> {
    Err("Janela ativa exige Windows.".to_owned())
}

#[cfg(windows)]
fn validate_external_hwnd(raw: isize) -> Result<(windows_sys::Win32::Foundation::HWND, WindowInfo), String> {
    let hwnd = raw as windows_sys::Win32::Foundation::HWND;
    let info = read_window_info(hwnd)
        .ok_or_else(|| "Janela não encontrada, invisível ou pertence ao RemoteDesk.".to_owned())?;
    Ok((hwnd, info))
}

#[cfg(windows)]
pub async fn focus_window(manager: &AgentSessionManager, args: HwndArgs) -> Result<Value, String> {
    let (monitor, lease) = manager.with_session(|state| {
        if !state.permissions.input_control || !state.permissions.screen_view {
            return Err("Visão de tela e controle de entrada são necessários para ativar janelas.".into());
        }
        if state.control_paused {
            return Err("Controle pausado pelo usuário no RemoteDesk.".into());
        }
        let monitor = state.selected_monitor.clone().ok_or("Nenhum monitor autorizado selecionado.")?;
        let lease = state.lease.clone().ok_or("Lease nativa de controle indisponível.")?;
        state.keyboard_target = None;
        Ok((monitor, lease))
    })?;
    tokio::task::spawn_blocking(move || activate_window(args, &monitor, &lease))
        .await
        .map_err(|_| "Falha ao executar a ativação da janela.".to_owned())?
}

#[cfg(windows)]
fn activate_window(
    args: HwndArgs,
    monitor: &crate::native_lease::MonitorStamp,
    lease: &crate::native_lease::Lease,
) -> Result<Value, String> {
    use std::{thread::sleep, time::Duration};
    use windows_sys::Win32::{
        Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONULL},
        UI::WindowsAndMessaging::{
            GetForegroundWindow, GetWindowThreadProcessId, IsIconic,
            SetForegroundWindow, ShowWindowAsync, SW_RESTORE,
        },
    };

    let (hwnd, before) = validate_external_hwnd(args.hwnd)?;
    if crate::native_monitor::exact_monitor(monitor.id)?.1 != *monitor {
        return Err("FOCUS_NOT_CONFIRMED: O monitor mudou desde a autorização.".into());
    }
    let original = unsafe { GetForegroundWindow() };
    let physical_epoch = crate::mcp_hotkeys::physical_input_epoch();
    let check_target = || {
        if physical_epoch.is_some() && crate::mcp_hotkeys::physical_input_epoch() != physical_epoch {
            return Err("HUMAN_INPUT_DETECTED: A tentativa de foco foi interrompida por entrada física local.".into());
        }
        crate::mcp_tools_input::verify_safe_input_environment(None)?;
        let mut pid = 0;
        if unsafe { GetWindowThreadProcessId(hwnd, &mut pid) } == 0 || pid != before.pid {
            return Err("FOCUS_NOT_CONFIRMED: A janela foi fechada ou mudou de processo.".into());
        }
        let handle = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONULL) };
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if handle.is_null() || unsafe { GetMonitorInfoW(handle, &mut info) } == 0 {
            return Err("FOCUS_NOT_CONFIRMED: O monitor de destino não pôde ser identificado.".into());
        }
        let bounds = info.rcMonitor;
        if (bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top)
            != (monitor.x, monitor.y, monitor.width as i32, monitor.height as i32)
        {
            return Err("FOCUS_NOT_CONFIRMED: A janela está em outro monitor. Selecione o monitor autorizado correspondente.".into());
        }
        let foreground = unsafe { GetForegroundWindow() };
        if !foreground.is_null() && foreground != original && foreground != hwnd {
            return Err("FOCUS_NOT_CONFIRMED: Outra janela assumiu o foco durante a ativação.".into());
        }
        Ok(())
    };
    let confirmed = || -> Result<Option<Value>, String> {
        if lease.control_paused() {
            return Err("Controle pausado pelo usuário no RemoteDesk.".into());
        }
        lease.check(true)?;
        check_target()?;
        if unsafe { GetForegroundWindow() } != hwnd || unsafe { IsIconic(hwnd) } != 0 {
            return Ok(None);
        }
        let (_, current) = validate_external_hwnd(args.hwnd)?;
        if current.pid != before.pid || unsafe { GetForegroundWindow() } != hwnd {
            return Err("FOCUS_NOT_CONFIRMED: O foco mudou durante a verificação.".into());
        }
        lease.check(true)?;
        Ok(Some(json!({ "ok": true, "focused": true, "window": current })))
    };
    if let Some(result) = confirmed()? {
        return Ok(result);
    }
    if unsafe { IsIconic(hwnd) } != 0 {
        lease.with_io(true, |permit| permit.step(check_target, || {
            if unsafe { ShowWindowAsync(hwnd, SW_RESTORE) } == 0 {
                return Err("FOCUS_NOT_CONFIRMED: O Windows recusou a restauração da janela.".into());
            }
            Ok(())
        }))?;
        for _ in 0..8 {
            sleep(Duration::from_millis(25));
            if let Some(result) = confirmed()? {
                return Ok(result);
            }
            if unsafe { IsIconic(hwnd) } == 0 {
                break;
            }
        }
        if unsafe { IsIconic(hwnd) } != 0 {
            return Err("FOCUS_NOT_CONFIRMED: A janela continuou minimizada após a restauração.".into());
        }
    }
    for _ in 0..2 {
        let accepted = lease.with_io(true, |permit| {
            permit.step(check_target, || Ok(unsafe { SetForegroundWindow(hwnd) } != 0))
        })?;
        // A refusal needs only a short observation for an in-flight activation.
        let observations = if accepted { 6 } else { 2 };
        for _ in 0..observations {
            if let Some(result) = confirmed()? {
                return Ok(result);
            }
            sleep(Duration::from_millis(25));
        }
    }
    if let Some(result) = confirmed()? {
        return Ok(result);
    }
    let target = if before.window_kind == "applicationFrame" { "a janela principal do aplicativo (ApplicationFrameHost)" } else { "a janela solicitada" };
    Err(format!("FOCUS_NOT_CONFIRMED: O Windows manteve outra janela em primeiro plano ao tentar ativar {target}."))
}

#[cfg(windows)]
pub fn minimize_window(args: HwndArgs) -> Result<Value, String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_MINIMIZE};
    let (hwnd, info) = validate_external_hwnd(args.hwnd)?;
    unsafe { ShowWindow(hwnd, SW_MINIMIZE) };
    Ok(json!({ "ok": true, "minimized": true, "hwnd": info.hwnd }))
}

#[cfg(windows)]
pub fn maximize_window(args: HwndArgs) -> Result<Value, String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_MAXIMIZE};
    let (hwnd, info) = validate_external_hwnd(args.hwnd)?;
    unsafe { ShowWindow(hwnd, SW_MAXIMIZE) };
    Ok(json!({ "ok": true, "maximized": true, "hwnd": info.hwnd }))
}

#[cfg(windows)]
pub fn move_window(manager: &AgentSessionManager, args: MoveWindowArgs) -> Result<Value, String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::MoveWindow;
    if args.width < 120 || args.height < 80 || args.width > 7680 || args.height > 4320 {
        return Err("Dimensões de janela inválidas.".to_owned());
    }
    let stamp = manager.with_session(|s| {
        s.selected_monitor
            .clone()
            .ok_or_else(|| "Nenhum monitor autorizado selecionado.".to_owned())
    })?;
    let max_x = stamp.x + stamp.width as i32;
    let max_y = stamp.y + stamp.height as i32;
    if args.x < stamp.x || args.y < stamp.y || args.x >= max_x || args.y >= max_y {
        return Err("Posição de destino fora do monitor autorizado.".to_owned());
    }
    let (hwnd, _) = validate_external_hwnd(args.hwnd)?;
    if unsafe { MoveWindow(hwnd, args.x, args.y, args.width, args.height, 1) } == 0 {
        return Err("Falha ao mover/redimensionar a janela.".to_owned());
    }
    Ok(json!({ "ok": true, "hwnd": args.hwnd, "x": args.x, "y": args.y, "width": args.width, "height": args.height }))
}

#[cfg(windows)]
pub fn capture_window(manager: &AgentSessionManager, args: HwndArgs) -> Result<Value, String> {
    manager.with_session(|s| {
        if !s.permissions.screen_view {
            return Err("Permissão 'screenView' não concedida.".to_owned());
        }
        Ok(())
    })?;
    let (_, info) = validate_external_hwnd(args.hwnd)?;
    let windows = xcap::Window::all().map_err(|_| "Falha ao enumerar janelas para captura.")?;
    let target = windows
        .into_iter()
        .find(|w| w.pid().ok() == Some(info.pid) && w.title().ok().as_deref() == Some(info.title.as_str()))
        .ok_or_else(|| "Janela não disponível para captura direta (verifique se não está minimizada).".to_owned())?;
    let rgba = target
        .capture_image()
        .map_err(|_| "Captura da janela falhou.".to_owned())?;
    let dyn_img = DynamicImage::ImageRgba8(rgba);
    let (w, h) = (dyn_img.width(), dyn_img.height());
    let scaled = if w > 1280 || h > 1280 {
        let ratio = (1280.0 / w.max(h) as f64).min(1.0);
        dyn_img.resize_exact(
            ((w as f64) * ratio).round().max(1.0) as u32,
            ((h as f64) * ratio).round().max(1.0) as u32,
            FilterType::Triangle,
        )
    } else {
        dyn_img
    };
    let out_w = scaled.width();
    let out_h = scaled.height();
    let mut buf = Vec::new();
    JpegEncoder::new_with_quality(&mut buf, 75)
        .encode_image(&scaled.to_rgb8())
        .map_err(|_| "Falha ao codificar captura da janela.".to_owned())?;
    Ok(json!({
        "content": [
            { "type": "image", "data": STANDARD.encode(buf), "mimeType": "image/jpeg" },
            { "type": "text", "text": json!({ "hwnd": info.hwnd, "title": info.title, "pid": info.pid, "imageWidth": out_w, "imageHeight": out_h }).to_string() }
        ]
    }))
}

#[cfg(not(windows))]
pub async fn focus_window(_: &AgentSessionManager, _: HwndArgs) -> Result<Value, String> { Err("Exige Windows.".into()) }
#[cfg(not(windows))]
pub fn minimize_window(_: HwndArgs) -> Result<Value, String> { Err("Exige Windows.".into()) }
#[cfg(not(windows))]
pub fn maximize_window(_: HwndArgs) -> Result<Value, String> { Err("Exige Windows.".into()) }
#[cfg(not(windows))]
pub fn move_window(_: &AgentSessionManager, _: MoveWindowArgs) -> Result<Value, String> { Err("Exige Windows.".into()) }
#[cfg(not(windows))]
pub fn capture_window(_: &AgentSessionManager, _: HwndArgs) -> Result<Value, String> { Err("Exige Windows.".into()) }
