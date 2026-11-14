use super::*;
use crate::encrypted_session::{Received, INTERNAL_DATA_KIND};
#[cfg(windows)]
#[path = "physical_cipher_transport_tests.rs"]
mod physical;
struct BridgeDevice {
    inputs: Arc<std::sync::atomic::AtomicUsize>,
    released: Arc<AtomicBool>,
}
impl crate::native_device::Device for BridgeDevice {
    fn capture(&mut self, p: &crate::native_lease::Permit<'_>) -> Result<image::RgbaImage, String> {
        p.check()?;
        Ok(image::RgbaImage::from_pixel(
            2,
            2,
            image::Rgba([40, 50, 60, 255]),
        ))
    }
    fn input(
        &mut self,
        p: &crate::native_lease::Permit<'_>,
        _: crate::session_input::NativeInput,
    ) -> Result<(), String> {
        p.check()?;
        self.inputs.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
    fn release(&mut self) -> Result<(), String> {
        self.released.store(true, Ordering::SeqCst);
        Ok(())
    }
}
#[tokio::test]
async fn native_worker_bridge_round_trips_pixels_and_input_over_cipher_then_cleans_up() {
    let mut pair = Pair::new("CONTROL").await;
    tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            if matches!(
                pair.agent_events.recv().await.unwrap(),
                WireEvent::CipherLive
            ) {
                break;
            }
        }
    })
    .await
    .unwrap();
    let binding = crate::native_lease::Binding {
        origin: "https://fixture.invalid".into(),
        request_id: "r1".into(),
        operator_id: "u1".into(),
        device_id: "d1".into(),
        scope: "CONTROL".into(),
        generation: 1,
        peer_fingerprint: "a".repeat(64),
    };
    let lease = Arc::new(crate::native_lease::Lease::new(
        binding.clone(),
        Instant::now() + Duration::from_secs(10),
    ));
    lease.confirmed();
    lease.refresh_guard(true);
    lease.fresh_pong();
    let (stop, _stopped) = watch::channel(false);
    let controller =
        crate::native_session::NativeSession::new(lease.clone(), "agent", stop, pair.agent.clone());
    let inputs = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let released = Arc::new(AtomicBool::new(false));
    let grant = crate::native_lease::HumanGrant::from_dialog(
        binding,
        crate::native_lease::MonitorStamp {
            id: 7,
            name: "synthetic-only".into(),
            x: 0,
            y: 0,
            width: 2,
            height: 2,
        },
    );
    controller
        .start_test(
            grant,
            BridgeDevice {
                inputs: inputs.clone(),
                released: released.clone(),
            },
        )
        .unwrap();
    assert!(matches!(
        data_event(&mut pair.operator_events).await,
        Received::MediaReady(0)
    ));
    let Received::Frame(frame) = data_event(&mut pair.operator_events).await else {
        panic!("worker frame missing")
    };
    assert_eq!((frame.width, frame.height), (2, 2));
    pair.operator
        .send(Signal {
            kind: INTERNAL_DATA_KIND.into(),
            payload: MOUSE.into(),
        })
        .await
        .unwrap();
    let event = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            match pair.agent_events.recv().await.unwrap() {
                WireEvent::CipherLive => {
                    lease.refresh_guard(true);
                    lease.fresh_pong()
                }
                WireEvent::Data(Received::Input(event)) => break event,
                _ => {}
            }
        }
    })
    .await
    .unwrap();
    controller
        .command(crate::native_session::Command::Input(event))
        .unwrap();
    tokio::time::timeout(Duration::from_secs(1), async {
        while inputs.load(Ordering::SeqCst) == 0 {
            tokio::time::sleep(Duration::from_millis(2)).await
        }
    })
    .await
    .unwrap();
    pair.fixture.revoke();
    pair.closed().await;
    controller.stop();
    tokio::time::timeout(Duration::from_secs(1), async {
        while !released.load(Ordering::SeqCst) {
            tokio::time::sleep(Duration::from_millis(2)).await
        }
    })
    .await
    .unwrap();
    assert!(lease.check(false).is_err());
}
struct Pair {
    fixture: Fixture,
    agent: mpsc::Sender<Signal>,
    operator: mpsc::Sender<Signal>,
    agent_events: mpsc::UnboundedReceiver<WireEvent>,
    operator_events: mpsc::UnboundedReceiver<WireEvent>,
    workers: Vec<tokio::task::JoinHandle<Result<(), String>>>,
    allowed: Arc<AtomicBool>,
}
impl Drop for Pair {
    fn drop(&mut self) {
        for w in &self.workers {
            w.abort()
        }
    }
}
impl Pair {
    async fn new(scope: &str) -> Self {
        let fixture = Fixture::with_mode(
            "agent",
            if scope == "CONTROL" {
                "two-native-control"
            } else {
                "two-native"
            },
        )
        .await;
        let a = protected_test_seed(&fixture, "agent", 21);
        let o = protected_test_seed(&fixture, "operator", 22);
        let ap = crate::agent_identity::public_key(&a).unwrap();
        let op = crate::agent_identity::public_key(&o).unwrap();
        let mut ac = fixture.config("agent");
        ac.scope = scope.into();
        ac.handshake = Some(
            crate::mutual_handshake::Handshake::new("agent", "r1", "u1", "d1", a, &op).unwrap(),
        );
        let mut oc = fixture.config("operator");
        oc.scope = scope.into();
        oc.handshake = Some(
            crate::mutual_handshake::Handshake::new("operator", "r1", "u1", "d1", o, &ap).unwrap(),
        );
        let (a_stop, a_stopped) = watch::channel(false);
        let (o_stop, o_stopped) = watch::channel(false);
        // Workers retain a stop sender so closed watch channels cannot end them.
        let (a_tx, a_q) = mpsc::channel(8);
        let (o_tx, o_q) = mpsc::channel(8);
        let (a_events, arx) = mpsc::unbounded_channel();
        let (o_events, orx) = mpsc::unbounded_channel();
        let allowed = Arc::new(AtomicBool::new(true));
        let a_allowed = allowed.clone();
        let o_allowed = allowed.clone();
        let atls = fixture.trusted();
        let otls = fixture.trusted();
        let aw = tokio::spawn(async move {
            let _keep = a_stop;
            run(
                ac,
                atls,
                a_stopped,
                a_q,
                move || {
                    let v = a_allowed.clone();
                    async move { v.load(Ordering::SeqCst) }
                },
                move |e| {
                    let _ = a_events.send(e);
                },
            )
            .await
        });
        let ow = tokio::spawn(async move {
            let _keep = o_stop;
            run(
                oc,
                otls,
                o_stopped,
                o_q,
                move || {
                    let v = o_allowed.clone();
                    async move { v.load(Ordering::SeqCst) }
                },
                move |e| {
                    let _ = o_events.send(e);
                },
            )
            .await
        });
        let mut pair = Self {
            fixture,
            agent: a_tx,
            operator: o_tx,
            agent_events: arx,
            operator_events: orx,
            workers: vec![aw, ow],
            allowed,
        };
        for events in [&mut pair.agent_events, &mut pair.operator_events] {
            tokio::time::timeout(Duration::from_secs(8), async {
                loop {
                    if matches!(
                        events
                            .recv()
                            .await
                            .expect("Cipher ended before confirmation"),
                        WireEvent::CipherReady
                    ) {
                        break;
                    }
                }
            })
            .await
            .expect("Two peers must confirm derived keys");
        }
        pair
    }
    async fn closed(&mut self) {
        for worker in self.workers.drain(..) {
            assert!(tokio::time::timeout(Duration::from_secs(4), worker)
                .await
                .unwrap()
                .unwrap()
                .is_err())
        }
        assert!(self
            .agent
            .send(Signal {
                kind: INTERNAL_DATA_KIND.into(),
                payload: "{}".into()
            })
            .await
            .is_err());
        assert!(self
            .operator
            .send(Signal {
                kind: INTERNAL_DATA_KIND.into(),
                payload: "{}".into()
            })
            .await
            .is_err());
    }
}
async fn data_event(rx: &mut mpsc::UnboundedReceiver<WireEvent>) -> Received {
    tokio::time::timeout(Duration::from_secs(5), async {
        loop {
            if let WireEvent::Data(data) = rx.recv().await.expect("Data channel closed") {
                if !matches!(data, Received::Partial) {
                    return data;
                }
            }
        }
    })
    .await
    .unwrap()
}
const MOUSE: &str =
    r#"{"type":"input","seq":0,"device":"mouse","kind":"move","x_norm":0.75,"y_norm":0.25}"#;
#[tokio::test]
async fn encrypted_transport_two_rust_peers_exchange_jpeg_mouse_keyboard_and_revoke() {
    let mut pair = Pair::new("CONTROL").await;
    let meta = crate::session_frames::Fragment {
        message_type: "frame".into(),
        seq: 0,
        frame_id: "synthetic-jpeg-only".into(),
        part: 0,
        parts: 1,
        display_id: 0,
        width: 2,
        height: 2,
        format: "jpeg".into(),
        timestamp: 123,
        data: String::new(),
    };
    let frames = crate::session_frames::encode_rgba_chunked(
        &mut crate::capture::FrameEncoder::new(75),
        meta,
        &[180; 16],
        2048,
    )
    .unwrap();
    for frame in frames {
        pair.agent
            .send(Signal {
                kind: INTERNAL_DATA_KIND.into(),
                payload: serde_json::to_string(&frame).unwrap(),
            })
            .await
            .unwrap()
    }
    let Received::Frame(frame) = data_event(&mut pair.operator_events).await else {
        panic!("must receive JPEG")
    };
    use base64::Engine;
    let jpeg = base64::engine::general_purpose::STANDARD
        .decode(frame.data)
        .unwrap();
    assert_eq!(image::load_from_memory(&jpeg).unwrap().width(), 2);
    pair.operator
        .send(Signal {
            kind: INTERNAL_DATA_KIND.into(),
            payload: MOUSE.into(),
        })
        .await
        .unwrap();
    let Received::Input(crate::session_input::NativeInput::Mouse(mouse)) =
        data_event(&mut pair.agent_events).await
    else {
        panic!("must receive mouse")
    };
    assert_eq!(mouse.x_norm, 0.75);
    pair.operator.send(Signal{kind:INTERNAL_DATA_KIND.into(),payload:r#"{"type":"input","seq":1,"device":"keyboard","kind":"type","text":"synthetic-keyboard-only"}"#.into()}).await.unwrap();
    let Received::Input(crate::session_input::NativeInput::Keyboard(keyboard)) =
        data_event(&mut pair.agent_events).await
    else {
        panic!("must receive keyboard")
    };
    assert_eq!(keyboard.text.as_deref(), Some("synthetic-keyboard-only"));
    let seen = wait_file(&pair.fixture.root.path().join("cipher-observed")).await;
    assert!(!seen.contains("synthetic-keyboard-only"));
    assert!(!seen.contains("synthetic-jpeg-only"));
    assert!(!seen.contains("x_norm"));
    pair.fixture.revoke();
    pair.closed().await;
    assert!(crate::session_pipeline::require_available().is_err());
}
#[tokio::test]
async fn encrypted_transport_replay_and_tampering_close_both_peers() {
    for command in [b"replay-cipher\n".as_slice(), b"tamper-cipher\n".as_slice()] {
        let mut pair = Pair::new("VIEW").await;
        pair.fixture
            .child
            .stdin
            .as_mut()
            .unwrap()
            .write_all(command)
            .unwrap();
        pair.closed().await;
    }
}
#[tokio::test]
async fn encrypted_transport_plain_signals_do_not_replace_fresh_challenge_responses() {
    let mut pair = Pair::new("CONTROL").await;
    pair.fixture
        .child
        .stdin
        .as_mut()
        .unwrap()
        .write_all(b"silence-native\n")
        .unwrap();
    pair.closed().await;
}
#[tokio::test]
async fn encrypted_transport_denies_view_input_wrong_direction_and_lost_authorization() {
    for mode in ["view", "direction", "guard", "network"] {
        let mut pair = Pair::new(if mode == "view" { "VIEW" } else { "CONTROL" }).await;
        match mode {
            "view" => pair
                .operator
                .send(Signal {
                    kind: INTERNAL_DATA_KIND.into(),
                    payload: MOUSE.into(),
                })
                .await
                .unwrap(),
            "direction" => pair
                .agent
                .send(Signal {
                    kind: INTERNAL_DATA_KIND.into(),
                    payload: MOUSE.into(),
                })
                .await
                .unwrap(),
            "guard" => pair.allowed.store(false, Ordering::SeqCst),
            _ => {
                pair.fixture.child.kill().unwrap();
                pair.fixture.child.wait().unwrap();
            }
        }
        pair.closed().await;
    }
}
