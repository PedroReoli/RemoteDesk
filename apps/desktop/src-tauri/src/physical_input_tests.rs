use super::*;
use crate::{
    input::{KeyboardInputPayload, MouseInputPayload},
    native_lease::{Binding, HumanGrant, Lease, MonitorStamp},
    session_input::NativeInput,
};
use serde::Deserialize;
use std::{
    process::{Child, Command, Stdio},
    sync::Arc,
    time::{Duration, Instant},
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TargetCoordinates {
    handle: i64,
    button_x: i32,
    button_y: i32,
    text_x: i32,
    text_y: i32,
}

struct TargetProcess(Child);
impl Drop for TargetProcess {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[link(name = "user32")]
unsafe extern "system" {
    fn AttachThreadInput(id_attach: u32, id_attach_to: u32, attach: i32) -> i32;
}

fn cursor() -> windows_sys::Win32::Foundation::POINT {
    let mut point = windows_sys::Win32::Foundation::POINT { x: 0, y: 0 };
    assert_ne!(
        unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetPhysicalCursorPos(&mut point) },
        0,
        "physical cursor position"
    );
    point
}

fn monitor_at(point: windows_sys::Win32::Foundation::POINT) -> MonitorStamp {
    xcap::Monitor::all()
        .expect("physical monitor enumeration")
        .into_iter()
        .filter_map(|monitor| monitor.id().ok())
        .filter_map(|id| {
            crate::native_monitor::exact_monitor(id)
                .ok()
                .map(|(_, stamp)| stamp)
        })
        .find(|stamp| {
            let right = i64::from(stamp.x) + i64::from(stamp.width);
            let bottom = i64::from(stamp.y) + i64::from(stamp.height);
            i64::from(point.x) >= i64::from(stamp.x)
                && i64::from(point.x) < right
                && i64::from(point.y) >= i64::from(stamp.y)
                && i64::from(point.y) < bottom
        })
        .expect("cursor inside an exact physical monitor")
}

fn normalized(stamp: &MonitorStamp, point: (i32, i32)) -> (f64, f64) {
    let x = f64::from(point.0 - stamp.x) / f64::from(stamp.width - 1);
    let y = f64::from(point.1 - stamp.y) / f64::from(stamp.height - 1);
    assert_eq!(
        crate::native_pointer::coordinates(stamp, x, y).expect("target coordinate"),
        point
    );
    (x, y)
}

fn wait_file(path: &std::path::Path, child: &mut Child) -> String {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if let Ok(value) = std::fs::read_to_string(path) {
            return value;
        }
        assert!(
            child.try_wait().expect("target status").is_none(),
            "target exited early"
        );
        assert!(Instant::now() < deadline, "target signal timed out");
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn wait_exact(path: &std::path::Path, expected: &str, child: &mut Child) {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if matches!(std::fs::read_to_string(path), Ok(value) if value == expected) {
            return;
        }
        assert!(
            child.try_wait().expect("target status").is_none(),
            "target exited early"
        );
        assert!(Instant::now() < deadline, "target signal timed out");
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn mouse(kind: &str, stamp: &MonitorStamp, point: (i32, i32)) -> NativeInput {
    let (x_norm, y_norm) = normalized(stamp, point);
    NativeInput::Mouse(MouseInputPayload {
        kind: kind.into(),
        x_norm,
        y_norm,
        button: Some("left".into()),
        delta_x: None,
        delta_y: None,
    })
}

fn window_process_at(point: (i32, i32)) -> u32 {
    let window = unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::WindowFromPoint(
            windows_sys::Win32::Foundation::POINT {
                x: point.0,
                y: point.1,
            },
        )
    };
    assert!(!window.is_null(), "no physical window at target coordinate");
    let mut pid = 0;
    unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(window, &mut pid)
    };
    pid
}

fn wait_foreground_process(expected_pid: u32, child: &mut Child) {
    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        let foreground =
            unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow() };
        let mut pid = 0;
        unsafe {
            windows_sys::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(
                foreground, &mut pid,
            )
        };
        if pid == expected_pid {
            return;
        }
        assert!(
            child.try_wait().expect("target status").is_none(),
            "target exited before receiving keyboard focus"
        );
        assert!(
            Instant::now() < deadline,
            "disposable target did not receive keyboard focus"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn activate_target(
    window: windows_sys::Win32::Foundation::HWND,
    expected_pid: u32,
    child: &mut Child,
) {
    let foreground = unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow() };
    let mut foreground_pid = 0;
    let foreground_thread = unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(
            foreground,
            &mut foreground_pid,
        )
    };
    let mut target_pid = 0;
    let target_thread = unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(
            window,
            &mut target_pid,
        )
    };
    assert_eq!(target_pid, expected_pid, "unexpected target window owner");
    assert_ne!(target_thread, 0, "target window thread");
    assert_ne!(foreground_thread, 0, "foreground window thread");
    let attached = foreground_thread != target_thread;
    if attached {
        assert_ne!(
            unsafe { AttachThreadInput(target_thread, foreground_thread, 1) },
            0,
            "attach disposable target to foreground input queue"
        );
    }
    let activated =
        unsafe { windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow(window) };
    if attached {
        assert_ne!(
            unsafe { AttachThreadInput(target_thread, foreground_thread, 0) },
            0,
            "detach disposable target from foreground input queue"
        );
    }
    assert_ne!(activated, 0, "activate disposable target window");
    wait_foreground_process(expected_pid, child);
}

#[test]
#[ignore = "clicks and types only in a disposable local target window; run explicitly on an authorized idle host"]
fn physical_click_and_keyboard_use_disposable_target_and_restore_cursor() {
    const TEXT: &str = "RemoteDesk-safe-physical-input";
    let before = cursor();
    let stamp = monitor_at(before);
    assert!(
        stamp.width >= 640 && stamp.height >= 400,
        "monitor too small for safe target"
    );
    let root = tempfile::tempdir().expect("physical input target directory");
    let title = format!("RemoteDesk physical input target {}", std::process::id());
    let script =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/physical_input_target.ps1");
    let left = stamp.x + (stamp.width as i32 - 520) / 2;
    let top = stamp.y + (stamp.height as i32 - 260) / 2;
    let mut target = TargetProcess(
        Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
            ])
            .arg(script)
            .arg("-Root")
            .arg(root.path())
            .arg("-Left")
            .arg(left.to_string())
            .arg("-Top")
            .arg(top.to_string())
            .arg("-Title")
            .arg(&title)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::inherit())
            .spawn()
            .expect("disposable physical input target"),
    );
    let coordinates: TargetCoordinates = serde_json::from_str(&wait_file(
        &root.path().join("coordinates.json"),
        &mut target.0,
    ))
    .expect("target coordinates");
    let window = coordinates.handle as usize as windows_sys::Win32::Foundation::HWND;
    assert!(!window.is_null(), "disposable target window handle");
    assert_eq!(
        window_process_at((coordinates.button_x, coordinates.button_y)),
        target.0.id(),
        "button target is not owned by the disposable process"
    );
    assert_eq!(
        window_process_at((coordinates.text_x, coordinates.text_y)),
        target.0.id(),
        "text target is not owned by the disposable process"
    );
    activate_target(window, target.0.id(), &mut target.0);

    let binding = Binding {
        origin: "physical-input-window-test".into(),
        request_id: "local-disposable-window".into(),
        operator_id: "local-operator".into(),
        device_id: "local-device".into(),
        scope: "CONTROL".into(),
        generation: 1,
        peer_fingerprint: "d".repeat(64),
    };
    let lease = Arc::new(Lease::new(
        binding.clone(),
        Instant::now() + Duration::from_secs(15),
    ));
    lease.confirmed();
    lease.refresh_guard(true);
    lease.fresh_pong();
    lease
        .authorize(HumanGrant::from_dialog(binding, stamp.clone()))
        .expect("test-only local CONTROL grant");
    let mut device = NativeDevice::open(stamp.clone(), true).expect("CONTROL device");

    lease
        .with_io(true, |permit| {
            device.input(
                permit,
                mouse(
                    "click",
                    &stamp,
                    (coordinates.button_x, coordinates.button_y),
                ),
            )
        })
        .expect("physical disposable button click");
    wait_exact(&root.path().join("clicked"), "clicked", &mut target.0);
    lease.refresh_guard(true);
    lease.fresh_pong();
    lease
        .with_io(true, |permit| {
            device.input(
                permit,
                mouse("click", &stamp, (coordinates.text_x, coordinates.text_y)),
            )
        })
        .expect("physical disposable text focus");
    wait_foreground_process(target.0.id(), &mut target.0);
    lease.refresh_guard(true);
    lease.fresh_pong();
    lease
        .with_io(true, |permit| {
            device.input(
                permit,
                NativeInput::Keyboard(KeyboardInputPayload {
                    kind: "type".into(),
                    key: None,
                    code: None,
                    text: Some(TEXT.into()),
                    alt: false,
                    ctrl: false,
                    shift: false,
                    meta: false,
                }),
            )
        })
        .expect("physical disposable keyboard text");
    wait_exact(&root.path().join("text"), TEXT, &mut target.0);

    lease.refresh_guard(true);
    lease.fresh_pong();
    lease
        .with_io(true, |permit| {
            device.input(permit, mouse("move", &stamp, (before.x, before.y)))
        })
        .expect("restore physical cursor");
    let after = cursor();
    assert_eq!((after.x, after.y), (before.x, before.y));
    lease.stop();
    std::fs::write(root.path().join("stop"), b"stop").expect("stop target");
    let deadline = Instant::now() + Duration::from_secs(3);
    while target.0.try_wait().expect("target exit").is_none() {
        assert!(Instant::now() < deadline, "target did not close");
        std::thread::sleep(Duration::from_millis(20));
    }
    println!(
        "physical click and keyboard text were confined to the disposable target; cursor restored"
    );
}
