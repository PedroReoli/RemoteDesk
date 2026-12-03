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
        x: rect.left,
        y: rect.top,
        width,
        height,
    })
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
pub fn focus_window(args: HwndArgs) -> Result<Value, String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, IsIconic, SetForegroundWindow, ShowWindowAsync, SW_RESTORE,
    };
    let (hwnd, before) = validate_external_hwnd(args.hwnd)?;
    if unsafe { GetForegroundWindow() } != hwnd {
        if unsafe { IsIconic(hwnd) } != 0 {
            unsafe { ShowWindowAsync(hwnd, SW_RESTORE) };
        }
        unsafe { SetForegroundWindow(hwnd) };
    }
    for _ in 0..6 {
        if unsafe { GetForegroundWindow() } == hwnd {
            let (_, current) = validate_external_hwnd(args.hwnd)?;
            if current.pid == before.pid {
                return Ok(json!({ "ok": true, "focused": true, "window": current }));
            }
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(25));
    }
    Err("FOCUS_NOT_CONFIRMED: O Windows não colocou a janela solicitada em primeiro plano. Peça ao usuário para ativá-la antes de enviar teclas.".to_owned())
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
pub fn focus_window(_: HwndArgs) -> Result<Value, String> { Err("Exige Windows.".into()) }
#[cfg(not(windows))]
pub fn minimize_window(_: HwndArgs) -> Result<Value, String> { Err("Exige Windows.".into()) }
#[cfg(not(windows))]
pub fn maximize_window(_: HwndArgs) -> Result<Value, String> { Err("Exige Windows.".into()) }
#[cfg(not(windows))]
pub fn move_window(_: &AgentSessionManager, _: MoveWindowArgs) -> Result<Value, String> { Err("Exige Windows.".into()) }
#[cfg(not(windows))]
pub fn capture_window(_: &AgentSessionManager, _: HwndArgs) -> Result<Value, String> { Err("Exige Windows.".into()) }
