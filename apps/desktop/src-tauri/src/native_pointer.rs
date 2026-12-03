use crate::native_lease::{MonitorStamp, Permit};
#[cfg(windows)]
pub fn focus_identity(p: &Permit<'_>) -> Result<(isize, u32), String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };
    external_foreground(p)?;
    let window = unsafe { GetForegroundWindow() };
    let mut pid = 0;
    if window.is_null()
        || unsafe { GetWindowThreadProcessId(window, &mut pid) } == 0
        || pid == 0
        || pid == std::process::id()
        || unsafe { GetForegroundWindow() } != window
    {
        return Err("Foco mudou ou não é verificável.".into());
    }
    p.check()?;
    Ok((window as isize, pid))
}
#[cfg(not(windows))]
pub fn focus_identity(_: &Permit<'_>) -> Result<(isize, u32), String> {
    Err("IO exige Windows.".into())
}
pub fn coordinates(m: &MonitorStamp, x: f64, y: f64) -> Result<(i32, i32), String> {
    if m.width == 0
        || m.height == 0
        || !x.is_finite()
        || !y.is_finite()
        || !(0.0..=1.0).contains(&x)
        || !(0.0..=1.0).contains(&y)
    {
        return Err("Coordenadas não autorizadas.".into());
    }
    let x =
        m.x.checked_add(
            i32::try_from((x * f64::from(m.width - 1)).round() as u32)
                .map_err(|_| "Coordenada excessiva.")?,
        )
        .ok_or("Coordenada excessiva.")?;
    let y =
        m.y.checked_add(
            i32::try_from((y * f64::from(m.height - 1)).round() as u32)
                .map_err(|_| "Coordenada excessiva.")?,
        )
        .ok_or("Coordenada excessiva.")?;
    Ok((x, y))
}
pub fn contains(m: &MonitorStamp, rect: (i32, i32, i32, i32)) -> bool {
    let Some(right) = m.x.checked_add(m.width as i32) else {
        return false;
    };
    let Some(bottom) = m.y.checked_add(m.height as i32) else {
        return false;
    };
    rect.0 >= m.x
        && rect.1 >= m.y
        && rect.2 <= right
        && rect.3 <= bottom
        && rect.0 < rect.2
        && rect.1 < rect.3
}
#[cfg(windows)]
pub fn process_image_name(pid: u32) -> String {
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
        },
    };
    if pid == 0 {
        return "desconhecido".into();
    }
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if handle.is_null() {
        return format!("pid:{pid}(protegido)");
    }
    let mut buf = [0u16; 260];
    let mut len = buf.len() as u32;
    let ok = unsafe { QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len) } != 0;
    unsafe { CloseHandle(handle) };
    if !ok || len == 0 {
        return format!("pid:{pid}");
    }
    let full = String::from_utf16_lossy(&buf[..len as usize]);
    full.rsplit(['\\', '/']).next().unwrap_or(&full).to_owned()
}

#[cfg(windows)]
pub fn external_foreground(p: &Permit<'_>) -> Result<(), String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };
    p.check()?;
    let window = unsafe { GetForegroundWindow() };
    let mut process = 0;
    let tid = if window.is_null() {
        0
    } else {
        unsafe { GetWindowThreadProcessId(window, &mut process) }
    };
    let own_pid = std::process::id();
    if window.is_null() || tid == 0 || process == 0 {
        eprintln!(
            "[remotedesk][fg] unverifiable fg_hwnd={:?} tid={tid} pid={process}",
            window as isize
        );
        return Err("Janela em foco não verificável para entrada de teclado.".into());
    }
    if process == own_pid {
        let proc_name = process_image_name(process);
        eprintln!(
            "[remotedesk][fg] own_process fg_hwnd={:?} pid={process} proc={proc_name}",
            window as isize
        );
        return Err(format!(
            "Entrada de teclado recusada: janela em foco pertence ao próprio RemoteDesk (pid={process}, processo={proc_name})."
        ));
    }
    p.check()
}
#[cfg(not(windows))]
pub fn external_foreground(_: &Permit<'_>) -> Result<(), String> {
    Err("IO exige Windows.".into())
}
#[cfg(windows)]
fn resolve_window_pid_at_cursor(actual: windows_sys::Win32::Foundation::POINT) -> (isize, u32, u32, (i32, i32)) {
    use windows_sys::Win32::{
        Foundation::POINT,
        UI::WindowsAndMessaging::{
            GetAncestor, GetCursorPos, GetWindowThreadProcessId, WindowFromPoint, GA_ROOT,
        },
    };
    let mut logical = POINT { x: actual.x, y: actual.y };
    let _ = unsafe { GetCursorPos(&mut logical) };
    let mut target = unsafe { WindowFromPoint(logical) };
    if target.is_null() && (logical.x != actual.x || logical.y != actual.y) {
        target = unsafe { WindowFromPoint(actual) };
    }
    if target.is_null() {
        return (0, 0, 0, (logical.x, logical.y));
    }
    let mut process = 0u32;
    let mut tid = unsafe { GetWindowThreadProcessId(target, &mut process) };
    if tid == 0 || process == 0 {
        let root = unsafe { GetAncestor(target, GA_ROOT) };
        if !root.is_null() {
            tid = unsafe { GetWindowThreadProcessId(root, &mut process) };
        }
    }
    (target as isize, tid, process, (logical.x, logical.y))
}

#[cfg(windows)]
pub fn move_cursor(p: &Permit<'_>, x: i32, y: i32) -> Result<(), String> {
    use windows_sys::Win32::{
        Foundation::POINT,
        UI::WindowsAndMessaging::{GetPhysicalCursorPos, SetPhysicalCursorPos},
    };
    p.check()?;
    if unsafe { SetPhysicalCursorPos(x, y) } == 0 {
        eprintln!("[remotedesk][move_cursor] SetPhysicalCursorPos({x}, {y}) failed");
        return Err("Windows recusou posicionamento físico do cursor.".into());
    }
    let mut actual = POINT { x: 0, y: 0 };
    if unsafe { GetPhysicalCursorPos(&mut actual) } == 0 || actual.x != x || actual.y != y {
        eprintln!(
            "[remotedesk][move_cursor] cursor_drift expected=({x},{y}) actual=({},{})",
            actual.x, actual.y
        );
        return Err(format!(
            "Cursor não atingiu o ponto consentido (esperado=({x},{y}), atual=({},{})).",
            actual.x, actual.y
        ));
    }
    let (hwnd, tid, process, logical) = resolve_window_pid_at_cursor(actual);
    let own_pid = std::process::id();
    let proc_name = process_image_name(process);
    if hwnd == 0 || tid == 0 || process == 0 {
        eprintln!(
            "[remotedesk][move_cursor] window_unverifiable phys=({x},{y}) actual=({},{}) logical=({},{}) hwnd={hwnd} tid={tid} pid={process}",
            actual.x, actual.y, logical.0, logical.1
        );
        return Err(format!(
            "Janela alvo não verificável nas coordenadas ({x},{y}) (hwnd={hwnd}, tid={tid}, pid={process})."
        ));
    }
    if process == own_pid {
        eprintln!(
            "[remotedesk][move_cursor] own_process phys=({x},{y}) hwnd={hwnd} pid={process} proc={proc_name}"
        );
        return Err(format!(
            "Entrada remota recusada: alvo pertence ao próprio RemoteDesk (hwnd={hwnd}, pid={process}, processo={proc_name})."
        ));
    }
    eprintln!(
        "[remotedesk][move_cursor] ok phys=({x},{y}) actual=({},{}) logical=({},{}) hwnd={hwnd} pid={process} proc={proc_name}",
        actual.x, actual.y, logical.0, logical.1
    );
    p.check()
}
fn target_valid(expected: (i32, i32), actual: (i32, i32), pid: u32, own_pid: u32) -> bool {
    actual == expected && pid != 0 && pid != own_pid
}

// Recheck cursor and target immediately before each state-changing mouse action.
#[cfg(windows)]
pub fn verify_target(p: &Permit<'_>, x: i32, y: i32) -> Result<(), String> {
    use windows_sys::Win32::{Foundation::POINT, UI::WindowsAndMessaging::GetPhysicalCursorPos};
    p.check()?;
    let mut actual = POINT { x: 0, y: 0 };
    if unsafe { GetPhysicalCursorPos(&mut actual) } == 0 {
        eprintln!("[remotedesk][verify_target] GetPhysicalCursorPos failed expected=({x},{y})");
        return Err("Cursor não verificável; sessão encerrada.".into());
    }
    let (hwnd, tid, process, logical) = resolve_window_pid_at_cursor(actual);
    let own_pid = std::process::id();
    let proc_name = process_image_name(process);
    if hwnd == 0 || tid == 0 || !target_valid((x, y), (actual.x, actual.y), process, own_pid) {
        let reason = if hwnd == 0 {
            "target_hwnd_null"
        } else if tid == 0 {
            "target_tid_zero"
        } else if (actual.x, actual.y) != (x, y) {
            "cursor_drift"
        } else if process == own_pid {
            "own_process"
        } else {
            "target_pid_zero"
        };
        eprintln!(
            "[remotedesk][verify_target] {reason} expected=({x},{y}) actual=({},{}) logical=({},{}) hwnd={hwnd} tid={tid} pid={process} proc={proc_name} own_pid={own_pid}",
            actual.x, actual.y, logical.0, logical.1
        );
        if process == own_pid {
            return Err(format!(
                "Entrada remota recusada: janela alvo pertence ao próprio RemoteDesk (hwnd={hwnd}, pid={process}, processo={proc_name})."
            ));
        }
        return Err(format!(
            "Janela alvo não verificável ou alterada ({reason}: esperado=({x},{y}), atual=({},{}), hwnd={hwnd}, pid={process}, processo={proc_name}).",
            actual.x, actual.y
        ));
    }
    p.check()
}
#[cfg(not(windows))]
pub fn verify_target(_: &Permit<'_>, _: i32, _: i32) -> Result<(), String> {
    Err("IO exige Windows.".into())
}
#[cfg(windows)]
pub fn focused(p: &Permit<'_>, m: &MonitorStamp) -> Result<(), String> {
    use windows_sys::Win32::{
        Foundation::RECT,
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS},
        UI::WindowsAndMessaging::GetForegroundWindow,
    };
    external_foreground(p)?;
    let window = unsafe { GetForegroundWindow() };
    if window.is_null() {
        return Err("Janela em foco não verificável.".into());
    }
    let mut rect = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    let hr = unsafe {
        DwmGetWindowAttribute(
            window,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            &mut rect as *mut _ as *mut _,
            std::mem::size_of::<RECT>() as u32,
        )
    };
    if hr != 0 || !contains(m, (rect.left, rect.top, rect.right, rect.bottom)) {
        return Err("Janela em foco fora do monitor consentido; teclado encerrado.".into());
    }
    p.check()
}
#[cfg(not(windows))]
pub fn move_cursor(_: &Permit<'_>, _: i32, _: i32) -> Result<(), String> {
    Err("IO exige Windows.".into())
}
#[cfg(not(windows))]
pub fn focused(_: &Permit<'_>, _: &MonitorStamp) -> Result<(), String> {
    Err("IO exige Windows.".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pointer_target_rejects_cursor_drift_and_own_or_unknown_process() {
        assert!(target_valid((-1, 9), (-1, 9), 42, 10));
        assert!(!target_valid((-1, 9), (0, 9), 42, 10));
        assert!(!target_valid((-1, 9), (-1, 9), 10, 10));
        assert!(!target_valid((-1, 9), (-1, 9), 0, 10));
    }
    #[test]
    fn native_pointer_edges_stay_inside_secondary_negative_origin() {
        let m = MonitorStamp {
            id: 9,
            name: "fake".into(),
            x: -1920,
            y: -100,
            width: 1920,
            height: 1080,
        };
        assert_eq!(coordinates(&m, 0.0, 0.0).unwrap(), (-1920, -100));
        assert_eq!(coordinates(&m, 1.0, 1.0).unwrap(), (-1, 979));
        assert!(coordinates(&m, f64::NAN, 0.0).is_err());
        assert!(coordinates(&m, 1.01, 0.0).is_err());
        assert!(contains(&m, (-1900, 0, -20, 950)));
        assert!(!contains(&m, (-1900, 0, 10, 950)));
        assert!(!contains(&m, (0, 0, 0, 0)));
    }
}
