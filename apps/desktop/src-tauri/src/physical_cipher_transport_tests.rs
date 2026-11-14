use super::*;
use base64::Engine;
use std::{
    sync::atomic::{AtomicBool, AtomicUsize},
    thread,
};

struct ObservedNativeDevice {
    inner: crate::native_device::NativeDevice,
    inputs: Arc<AtomicUsize>,
}
impl crate::native_device::Device for ObservedNativeDevice {
    fn capture(
        &mut self,
        permit: &crate::native_lease::Permit<'_>,
    ) -> Result<image::RgbaImage, String> {
        self.inner.capture(permit)
    }
    fn input(
        &mut self,
        permit: &crate::native_lease::Permit<'_>,
        event: crate::session_input::NativeInput,
    ) -> Result<(), String> {
        self.inner.input(permit, event)?;
        self.inputs.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
    fn release(&mut self) -> Result<(), String> {
        self.inner.release()
    }
    fn input_pending(&self) -> bool {
        self.inner.input_pending()
    }
}

fn current_cursor() -> windows_sys::Win32::Foundation::POINT {
    let mut point = windows_sys::Win32::Foundation::POINT { x: 0, y: 0 };
    assert_ne!(
        unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetPhysicalCursorPos(&mut point) },
        0,
        "physical cursor position"
    );
    point
}

fn monitor_at_cursor(
    point: windows_sys::Win32::Foundation::POINT,
) -> crate::native_lease::MonitorStamp {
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

#[tokio::test]
#[ignore = "captures the current physical Windows desktop and sends it through local TLS; run explicitly on an authorized host"]
async fn physical_frame_crosses_mutual_cipher_and_local_tls_without_input() {
    let mut pair = Pair::new("VIEW").await;
    tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            if matches!(
                pair.agent_events.recv().await.expect("agent wire event"),
                WireEvent::CipherLive
            ) {
                break;
            }
        }
    })
    .await
    .expect("mutual cipher liveness");

    let monitor_id = xcap::Monitor::all()
        .expect("physical monitor enumeration")
        .first()
        .expect("at least one physical monitor")
        .id()
        .expect("stable physical monitor id");
    let (_, stamp) =
        crate::native_monitor::exact_monitor(monitor_id).expect("physical monitor geometry");
    let binding = crate::native_lease::Binding {
        origin: "https://fixture.invalid".into(),
        request_id: "r1".into(),
        operator_id: "u1".into(),
        device_id: "d1".into(),
        scope: "VIEW".into(),
        generation: 1,
        peer_fingerprint: "a".repeat(64),
    };
    let lease = Arc::new(crate::native_lease::Lease::new(
        binding.clone(),
        Instant::now() + Duration::from_secs(15),
    ));
    lease.confirmed();
    lease.refresh_guard(true);
    lease.fresh_pong();
    let (stop, _stopped) = watch::channel(false);
    let controller =
        crate::native_session::NativeSession::new(lease.clone(), "agent", stop, pair.agent.clone());
    let grant = crate::native_lease::HumanGrant::from_dialog(binding, stamp.clone());

    let keep_fresh = Arc::new(AtomicBool::new(true));
    let refresh_lease = lease.clone();
    let refresh_flag = keep_fresh.clone();
    let refresher = thread::spawn(move || {
        for _ in 0..200 {
            if !refresh_flag.load(Ordering::SeqCst) || !refresh_lease.channel_fresh() {
                break;
            }
            refresh_lease.refresh_guard(true);
            refresh_lease.fresh_pong();
            thread::sleep(Duration::from_millis(50));
        }
    });
    controller.start(grant).expect("physical VIEW worker");
    assert!(matches!(
        data_event(&mut pair.operator_events).await,
        Received::MediaReady(0)
    ));
    let Received::Frame(frame) = data_event(&mut pair.operator_events).await else {
        panic!("physical JPEG missing at operator")
    };
    keep_fresh.store(false, Ordering::SeqCst);
    refresher.join().expect("freshness worker");

    let jpeg = base64::engine::general_purpose::STANDARD
        .decode(&frame.data)
        .expect("operator JPEG base64");
    let decoded = image::load_from_memory(&jpeg).expect("operator physical JPEG");
    assert_eq!(
        (decoded.width(), decoded.height()),
        (frame.width, frame.height)
    );
    assert!(frame.width <= 320 && frame.height <= 320);
    println!(
        "physical frame crossed mutual cipher and local TLS: {}x{} -> {}x{} JPEG",
        stamp.width, stamp.height, frame.width, frame.height
    );

    pair.fixture.revoke();
    pair.closed().await;
    controller.stop();
    assert!(lease.check(false).is_err());
}

#[tokio::test]
#[ignore = "sends a no-op physical cursor move through local TLS; run explicitly on an authorized idle host"]
async fn physical_noop_control_crosses_mutual_cipher_and_local_tls() {
    let before = current_cursor();
    let stamp = monitor_at_cursor(before);
    let x_norm = f64::from(before.x - stamp.x) / f64::from(stamp.width - 1);
    let y_norm = f64::from(before.y - stamp.y) / f64::from(stamp.height - 1);
    assert_eq!(
        crate::native_pointer::coordinates(&stamp, x_norm, y_norm)
            .expect("same physical cursor coordinate"),
        (before.x, before.y)
    );

    let mut pair = Pair::new("CONTROL").await;
    tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            if matches!(
                pair.agent_events.recv().await.expect("agent wire event"),
                WireEvent::CipherLive
            ) {
                break;
            }
        }
    })
    .await
    .expect("mutual cipher liveness");
    let binding = crate::native_lease::Binding {
        origin: "https://fixture.invalid".into(),
        request_id: "r1".into(),
        operator_id: "u1".into(),
        device_id: "d1".into(),
        scope: "CONTROL".into(),
        generation: 1,
        peer_fingerprint: "c".repeat(64),
    };
    let lease = Arc::new(crate::native_lease::Lease::new(
        binding.clone(),
        Instant::now() + Duration::from_secs(15),
    ));
    lease.confirmed();
    lease.refresh_guard(true);
    lease.fresh_pong();
    let (stop, _stopped) = watch::channel(false);
    let controller =
        crate::native_session::NativeSession::new(lease.clone(), "agent", stop, pair.agent.clone());
    let inputs = Arc::new(AtomicUsize::new(0));
    let device = ObservedNativeDevice {
        inner: crate::native_device::NativeDevice::open(stamp.clone(), true)
            .expect("CONTROL device"),
        inputs: inputs.clone(),
    };
    let grant = crate::native_lease::HumanGrant::from_dialog(binding, stamp);
    let keep_fresh = Arc::new(AtomicBool::new(true));
    let refresh_lease = lease.clone();
    let refresh_flag = keep_fresh.clone();
    let refresher = thread::spawn(move || {
        for _ in 0..200 {
            if !refresh_flag.load(Ordering::SeqCst) || !refresh_lease.channel_fresh() {
                break;
            }
            refresh_lease.refresh_guard(true);
            refresh_lease.fresh_pong();
            thread::sleep(Duration::from_millis(50));
        }
    });
    controller
        .start_test(grant, device)
        .expect("physical CONTROL worker");
    assert!(matches!(
        data_event(&mut pair.operator_events).await,
        Received::MediaReady(0)
    ));
    pair.operator
        .send(Signal {
            kind: INTERNAL_DATA_KIND.into(),
            payload: serde_json::json!({
                "type": "input",
                "seq": 0,
                "device": "mouse",
                "kind": "move",
                "x_norm": x_norm,
                "y_norm": y_norm
            })
            .to_string(),
        })
        .await
        .expect("encrypted no-op mouse send");
    let input = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            match pair.agent_events.recv().await.expect("agent input event") {
                WireEvent::CipherLive => {
                    lease.refresh_guard(true);
                    lease.fresh_pong();
                }
                WireEvent::Data(Received::Input(input)) => break input,
                _ => {}
            }
        }
    })
    .await
    .expect("encrypted no-op mouse receive");
    controller
        .command(crate::native_session::Command::Input(input))
        .expect("queue physical no-op mouse");
    tokio::time::timeout(Duration::from_secs(2), async {
        while inputs.load(Ordering::SeqCst) != 1 {
            tokio::time::sleep(Duration::from_millis(2)).await;
        }
    })
    .await
    .expect("physical no-op mouse execution");
    let after = current_cursor();
    assert_eq!((after.x, after.y), (before.x, before.y));
    println!("physical no-op CONTROL crossed mutual cipher and local TLS; no click, scroll or key was sent");

    pair.fixture.revoke();
    pair.closed().await;
    controller.stop();
    keep_fresh.store(false, Ordering::SeqCst);
    refresher.join().expect("freshness worker");
    assert!(lease.check(true).is_err());
}
