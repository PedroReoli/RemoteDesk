use super::*;
use crate::native_lease::{Binding, HumanGrant, MonitorStamp, Permit};
fn fixture_session() -> (
    Arc<NativeSession>,
    HumanGrant,
    async_mpsc::Receiver<crate::relay_wire::Signal>,
    watch::Receiver<bool>,
) {
    fixture_session_with_capacity(8)
}

#[test]
fn host_pause_revokes_only_control_for_the_current_session() {
    let (session, grant, _signals, _stopped) = fixture_session();
    session.lease.authorize(grant).unwrap();
    assert!(session.lease.check(true).is_ok());
    session.lease.pause_control();
    assert!(session.lease.check(false).is_ok());
    assert!(session.lease.check(true).is_err());
    assert!(session.command(Command::Release).is_ok());
    assert!(session.lease.channel_fresh());
}
fn fixture_session_with_capacity(
    capacity: usize,
) -> (
    Arc<NativeSession>,
    HumanGrant,
    async_mpsc::Receiver<crate::relay_wire::Signal>,
    watch::Receiver<bool>,
) {
    let binding = Binding {
        origin: "https://fixture.invalid".into(),
        request_id: "shutdown-r".into(),
        operator_id: "u".into(),
        device_id: "d".into(),
        scope: "CONTROL".into(),
        generation: 1,
        peer_fingerprint: "a".repeat(64),
    };
    let lease = Arc::new(Lease::new(
        binding.clone(),
        Instant::now() + Duration::from_secs(10),
    ));
    lease.confirmed();
    lease.refresh_guard(true);
    lease.fresh_pong();
    let grant = HumanGrant::from_dialog(
        binding,
        MonitorStamp {
            id: 4,
            name: "synthetic".into(),
            x: 0,
            y: 0,
            width: 2,
            height: 2,
        },
    );
    let (stop, stopped) = watch::channel(false);
    let (tx, rx) = async_mpsc::channel(capacity);
    (
        NativeSession::new(lease, "agent", stop, tx),
        grant,
        rx,
        stopped,
    )
}
struct PendingRelease {
    entered: mpsc::Sender<()>,
    finish: mpsc::Receiver<()>,
}
struct CleanupFailure;
impl Device for CleanupFailure {
    fn capture(&mut self, _: &Permit<'_>) -> Result<image::RgbaImage, String> {
        Err("synthetic-driver-fault".into())
    }
    fn input(&mut self, _: &Permit<'_>, _: NativeInput) -> Result<(), String> {
        Err("synthetic-driver-fault".into())
    }
    fn release(&mut self) -> Result<(), String> {
        Err("synthetic-release-fault".into())
    }
}
impl Device for PendingRelease {
    fn capture(&mut self, p: &Permit<'_>) -> Result<image::RgbaImage, String> {
        p.check()?;
        Ok(image::RgbaImage::new(2, 2))
    }
    fn input(&mut self, p: &Permit<'_>, _: NativeInput) -> Result<(), String> {
        p.check()
    }
    fn release(&mut self) -> Result<(), String> {
        self.entered.send(()).unwrap();
        self.finish.recv().unwrap();
        Ok(())
    }
}
#[test]
fn native_session_shutdown_waits_for_driver_cleanup_and_open_failure_stays_closed() {
    let (session, grant, _rx, stopped) = fixture_session();
    let (entered, when_entered) = mpsc::channel();
    let (finish, when_finish) = mpsc::channel();
    session
        .start_test(
            grant,
            PendingRelease {
                entered,
                finish: when_finish,
            },
        )
        .unwrap();
    assert!(session.running());
    session.stop();
    when_entered.recv_timeout(Duration::from_secs(1)).unwrap();
    assert!(*stopped.borrow());
    assert!(session.running());
    assert!(session.lease.check(false).is_err());
    finish.send(()).unwrap();
    let until = Instant::now() + Duration::from_secs(1);
    while session.running() {
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(2));
    }
    let (session, grant, _rx, _stopped) = fixture_session();
    session
        .start_driver::<FakeDevice>(grant, |_, _| Err("synthetic-open-fault".into()))
        .unwrap();
    let until = Instant::now() + Duration::from_secs(1);
    while session.error().is_none() {
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(2));
    }
    assert!(!session.running());
    assert!(session.lease.check(false).is_err());
    let (session, grant, _rx, _stopped) = fixture_session();
    session.start_test(grant, CleanupFailure).unwrap();
    let until = Instant::now() + Duration::from_secs(1);
    while session.running() {
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(2));
    }
    assert!(
        !session.io_idle(),
        "unconfirmed cleanup must block reconnect and window destruction"
    );
    assert!(session.error().is_some());
}
struct FakeDevice {
    captures: Arc<std::sync::atomic::AtomicUsize>,
    inputs: Arc<std::sync::atomic::AtomicUsize>,
    released: Arc<AtomicBool>,
    fail: Arc<AtomicBool>,
}
struct HeldDevice {
    lease: Arc<Lease>,
    held: bool,
    revoke: bool,
    log: Arc<Mutex<Vec<&'static str>>>,
}
impl Device for HeldDevice {
    fn capture(&mut self, p: &Permit<'_>) -> Result<image::RgbaImage, String> {
        p.check()?;
        assert!(!self.held, "capture must not delay release of held input");
        self.log.lock().unwrap().push("capture");
        Ok(image::RgbaImage::new(2, 2))
    }
    fn input(&mut self, p: &Permit<'_>, _: NativeInput) -> Result<(), String> {
        p.check()?;
        self.held = true;
        self.log.lock().unwrap().push("press");
        if self.revoke {
            self.lease.stop();
        }
        Ok(())
    }
    fn input_pending(&self) -> bool {
        self.held
    }
    fn release(&mut self) -> Result<(), String> {
        self.held = false;
        self.log.lock().unwrap().push("release");
        Ok(())
    }
}
#[test]
fn native_session_idle_input_releases_without_capture_and_revocation_discards_queue() {
    for revoke in [false, true] {
        let (session, grant, _messages, _stopped) = fixture_session();
        session.lease.authorize(grant).unwrap();
        let (tx, rx) = mpsc::sync_channel(8);
        for _ in 0..2 {
            tx.send(Command::Input(NativeInput::Mouse(
                crate::input::MouseInputPayload {
                    kind: "down".into(),
                    x_norm: 0.5,
                    y_norm: 0.5,
                    button: Some("left".into()),
                    delta_x: None,
                    delta_y: None,
                },
            )))
            .unwrap();
        }
        let log = Arc::new(Mutex::new(Vec::new()));
        let device = HeldDevice {
            lease: session.lease.clone(),
            held: false,
            revoke,
            log: log.clone(),
        };
        let worker_session = session.clone();
        let worker = std::thread::spawn(move || worker_session.run(device, rx));
        let until = Instant::now() + Duration::from_secs(1);
        while !log.lock().unwrap().contains(&"release") {
            assert!(Instant::now() < until);
            std::thread::sleep(Duration::from_millis(2));
        }
        session.stop();
        assert!(worker.join().unwrap().is_err());
        let events = log.lock().unwrap();
        let first_release = events.iter().position(|e| *e == "release").unwrap();
        assert!(!events[..first_release].contains(&"capture"));
        assert_eq!(
            events.iter().filter(|e| **e == "press").count(),
            if revoke { 1 } else { 2 }
        );
    }
}
impl Device for FakeDevice {
    fn capture(&mut self, p: &Permit<'_>) -> Result<image::RgbaImage, String> {
        p.check()?;
        if self.fail.load(Ordering::SeqCst) {
            return Err("synthetic capture fault".into());
        }
        self.captures.fetch_add(1, Ordering::SeqCst);
        Ok(image::RgbaImage::from_pixel(
            2,
            2,
            image::Rgba([80, 90, 100, 255]),
        ))
    }
    fn input(&mut self, p: &Permit<'_>, _: NativeInput) -> Result<(), String> {
        p.check()?;
        self.inputs.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
    fn release(&mut self) -> Result<(), String> {
        self.released.store(true, Ordering::SeqCst);
        Ok(())
    }
}
#[test]
fn native_session_counts_backpressure_without_claiming_delivery() {
    let (session, grant, _full_queue, _stopped) = fixture_session_with_capacity(1);
    session
        .start_test(
            grant,
            FakeDevice {
                captures: Arc::new(std::sync::atomic::AtomicUsize::new(0)),
                inputs: Arc::new(std::sync::atomic::AtomicUsize::new(0)),
                released: Arc::new(AtomicBool::new(false)),
                fail: Arc::new(AtomicBool::new(false)),
            },
        )
        .unwrap();
    let until = Instant::now() + Duration::from_secs(1);
    while session.transfer_metrics().dropped_frames == 0 {
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(2));
    }
    let metrics = session.transfer_metrics();
    assert_eq!(metrics.sent_frames, 0);
    assert_eq!(metrics.sent_bytes, 0);
    session.stop();
    let until = Instant::now() + Duration::from_secs(1);
    while session.running() {
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(2));
    }
}
#[test]
fn native_session_large_synthetic_image_degrades_without_breaking_frame_budget() {
    let mut seed = 12345u32;
    let pixels = image::RgbaImage::from_fn(320, 320, |_, _| {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        image::Rgba([seed as u8, (seed >> 8) as u8, (seed >> 16) as u8, 255])
    });
    let packets = super::bounded_frame(
        &pixels,
        &mut crate::capture::FrameEncoder::new(40),
        0,
        1,
        123,
    )
    .unwrap();
    assert!(packets.len() <= 4);
    assert!(packets[0].width <= 320);
    let mut receiver = crate::session_frames::FrameAssembler::default();
    let mut frame = None;
    for packet in packets {
        frame = receiver.push(packet, Instant::now()).unwrap()
    }
    assert!(frame.is_some());
}
#[test]
fn native_session_preserves_640_pixels_when_the_frame_fits_the_bounded_budget() {
    let pixels = image::RgbaImage::from_fn(1920, 1080, |x, y| {
        let block = ((x / 80) + (y / 80)) % 2;
        if block == 0 {
            image::Rgba([18, 52, 86, 255])
        } else {
            image::Rgba([230, 210, 70, 255])
        }
    });
    let packets = super::bounded_frame(
        &pixels,
        &mut crate::capture::FrameEncoder::new(40),
        0,
        1,
        123,
    )
    .unwrap();
    assert!(packets.len() <= 4);
    assert_eq!(packets[0].width, 640);
    assert_eq!(packets[0].height, 360);
}
#[test]
fn native_session_worker_encodes_selected_pixels_and_cleans_input_on_stop_or_failure() {
    for fault in [false, true] {
        let binding = Binding {
            origin: "https://fixture.invalid".into(),
            request_id: "r1".into(),
            operator_id: "u1".into(),
            device_id: "d1".into(),
            scope: "CONTROL".into(),
            generation: 1,
            peer_fingerprint: "a".repeat(64),
        };
        let lease = Arc::new(Lease::new(
            binding.clone(),
            Instant::now() + Duration::from_secs(20),
        ));
        lease.confirmed();
        lease.refresh_guard(true);
        lease.fresh_pong();
        lease
            .authorize(HumanGrant::from_dialog(
                binding,
                MonitorStamp {
                    id: 4,
                    name: "synthetic-test-only".into(),
                    x: 0,
                    y: 0,
                    width: 2,
                    height: 2,
                },
            ))
            .unwrap();
        let (stop, _stopped) = watch::channel(false);
        let (outgoing, mut messages) = async_mpsc::channel(8);
        let session = NativeSession::new(lease.clone(), "agent", stop, outgoing);
        let (tx, rx) = mpsc::sync_channel(8);
        let captures = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let inputs = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let released = Arc::new(AtomicBool::new(false));
        let fail = Arc::new(AtomicBool::new(false));
        let device = FakeDevice {
            captures: captures.clone(),
            inputs: inputs.clone(),
            released: released.clone(),
            fail: fail.clone(),
        };
        let runner = session.clone();
        let worker = std::thread::spawn(move || runner.run(device, rx));
        let first = messages.blocking_recv().unwrap();
        assert!(first.payload.contains("media-ready"));
        let frame = messages.blocking_recv().unwrap();
        let packet: crate::session_frames::Fragment = serde_json::from_str(&frame.payload).unwrap();
        assert_eq!((packet.display_id, packet.width, packet.height), (0, 2, 2));
        let until = Instant::now() + Duration::from_secs(1);
        let mut metrics = session.transfer_metrics();
        while metrics.sent_frames == 0 && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(5));
            metrics = session.transfer_metrics();
        }
        assert!(metrics.sent_frames >= 1);
        assert_eq!(metrics.dropped_frames, 0);
        assert!(metrics.sent_bytes >= frame.payload.len() as u64);
        tx.send(Command::Input(NativeInput::Mouse(
            crate::input::MouseInputPayload {
                kind: "down".into(),
                x_norm: 0.5,
                y_norm: 0.5,
                button: Some("left".into()),
                delta_x: None,
                delta_y: None,
            },
        )))
        .unwrap();
        let until = Instant::now() + Duration::from_secs(1);
        while inputs.load(Ordering::SeqCst) == 0 {
            assert!(Instant::now() < until);
            std::thread::sleep(Duration::from_millis(2))
        }
        if fault {
            fail.store(true, Ordering::SeqCst)
        } else {
            lease.stop()
        }
        assert!(worker.join().unwrap().is_err());
        assert!(released.load(Ordering::SeqCst));
        let captured = captures.load(Ordering::SeqCst);
        std::thread::sleep(Duration::from_millis(30));
        assert_eq!(captures.load(Ordering::SeqCst), captured);
    }
}
