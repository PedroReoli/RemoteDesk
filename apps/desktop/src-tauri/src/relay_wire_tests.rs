use super::*;
#[path = "cipher_transport_tests.rs"]
mod encrypted_tests;

#[tokio::test]
async fn two_native_mutual_peers_authenticate_each_other_and_close_on_relay_revocation() {
    let mut fixture = Fixture::with_mode("agent", "two-native").await;
    let agent = protected_test_seed(&fixture, "agent", 21);
    let operator = protected_test_seed(&fixture, "operator", 22);
    let agent_public = crate::agent_identity::public_key(&agent).unwrap();
    let operator_public = crate::agent_identity::public_key(&operator).unwrap();
    let mut a = fixture.config("agent");
    a.handshake = Some(
        crate::mutual_handshake::Handshake::new("agent", "r1", "u1", "d1", agent, &operator_public)
            .unwrap(),
    );
    let mut o = fixture.config("operator");
    o.handshake = Some(
        crate::mutual_handshake::Handshake::new(
            "operator",
            "r1",
            "u1",
            "d1",
            operator,
            &agent_public,
        )
        .unwrap(),
    );
    let (_a_stop, a_stopped) = watch::channel(false);
    let (_o_stop, o_stopped) = watch::channel(false);
    let (a_sender, a_queue) = mpsc::channel(8);
    let (o_sender, o_queue) = mpsc::channel(8);
    let (a_tx, mut a_rx) = mpsc::unbounded_channel();
    let (o_tx, mut o_rx) = mpsc::unbounded_channel();
    let a_worker = tokio::spawn(run(
        a,
        fixture.trusted(),
        a_stopped,
        a_queue,
        || async { true },
        move |e| {
            let _ = a_tx.send(e);
        },
    ));
    let o_worker = tokio::spawn(run(
        o,
        fixture.trusted(),
        o_stopped,
        o_queue,
        || async { true },
        move |e| {
            let _ = o_tx.send(e);
        },
    ));
    for receiver in [&mut a_rx, &mut o_rx] {
        tokio::time::timeout(Duration::from_secs(8), async {
            loop {
                if matches!(
                    receiver.recv().await.expect("Native peer ended"),
                    WireEvent::MutualVerified
                ) {
                    break;
                }
            }
        })
        .await
        .unwrap();
    }
    assert_eq!(
        wait_file(&fixture.root.path().join("handshake-audited")).await,
        "yes"
    );
    fixture.revoke();
    for worker in [a_worker, o_worker] {
        assert!(tokio::time::timeout(Duration::from_secs(4), worker)
            .await
            .unwrap()
            .unwrap()
            .is_err());
    }
    assert!(a_sender
        .send(Signal {
            kind: "answer".into(),
            payload: "must-not-send".into()
        })
        .await
        .is_err());
    assert!(o_sender
        .send(Signal {
            kind: "offer".into(),
            payload: "must-not-send".into()
        })
        .await
        .is_err());
    assert!(crate::session_pipeline::require_available().is_err());
}

#[tokio::test]
async fn production_relay_rejects_plaintext_media_after_valid_tls_join() {
    let fixture = Fixture::with_mode("agent", "quiet").await;
    let tcp = TcpStream::connect(("127.0.0.1", fixture.port))
        .await
        .unwrap();
    let tls = tokio_native_tls::TlsConnector::from(fixture.trusted())
        .connect("localhost", tcp)
        .await
        .unwrap();
    let (read, mut write) = tokio::io::split(tls);
    let mut lines = FramedRead::new(read, LinesCodec::new_with_max_length(16384));
    write.write_all(b"{\"type\":\"join\",\"role\":\"agent\",\"token\":\"example-agent-test-only\",\"requestId\":\"r1\",\"scope\":\"VIEW\"}\n").await.unwrap();
    let ready = tokio::time::timeout(Duration::from_secs(5), lines.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&ready).unwrap()["type"],
        "ready"
    );
    let mut encoder = crate::capture::FrameEncoder::new(75);
    let jpeg = encoder.encode_to_base64(1, 1, &[255, 0, 0, 255]).unwrap();
    let frame = serde_json::json!({ "type": "frame", "seq": 0, "frameId": "generated", "part": 0, "parts": 1, "displayId": 0, "width": 1, "height": 1, "format": "jpeg", "timestamp": 123, "data": jpeg });
    write
        .write_all((frame.to_string() + "\n").as_bytes())
        .await
        .unwrap();
    // A queued offer may precede EOF. No frame may be returned or forwarded.
    tokio::time::timeout(Duration::from_secs(4), async {
        while let Some(line) = lines.next().await {
            match line {
                Ok(line) => assert_eq!(
                    serde_json::from_str::<serde_json::Value>(&line).unwrap()["type"],
                    "signal"
                ),
                Err(_) => break,
            }
        }
    })
    .await
    .expect("Relay must close after forbidden media");
    wait_file(&fixture.root.path().join("peer-closed")).await;
    assert!(
        !fixture.root.path().join("received").exists(),
        "Peer must not receive plaintext media"
    );
}

#[tokio::test]
async fn native_receiver_rejects_unsolicited_media_and_drops_send_queue() {
    let mut fixture = Fixture::with_mode("agent", "quiet").await;
    let (_stop, stopped) = watch::channel(false);
    let (sender, outgoing) = mpsc::channel(8);
    let (event_tx, mut events) = mpsc::unbounded_channel();
    let worker = tokio::spawn(run(
        fixture.config("agent"),
        fixture.trusted(),
        stopped,
        outgoing,
        || async { true },
        move |event| {
            let _ = event_tx.send(event);
        },
    ));
    next_event(&mut events, true).await;
    fixture
        .child
        .stdin
        .as_mut()
        .unwrap()
        .write_all(b"inject-native-frame\n")
        .unwrap();
    let error = tokio::time::timeout(Duration::from_secs(4), worker)
        .await
        .unwrap()
        .unwrap()
        .unwrap_err();
    assert!(error.contains("incompatível"), "Unexpected result: {error}");
    assert!(sender
        .send(Signal {
            kind: "answer".into(),
            payload: "must-not-send".into()
        })
        .await
        .is_err());
    wait_file(&fixture.root.path().join("peer-closed")).await;
}

#[tokio::test]
async fn abrupt_relay_loss_ends_connection_and_drops_the_outgoing_queue() {
    let mut fixture = Fixture::with_mode("agent", "quiet").await;
    let (_stop, stopped) = watch::channel(false);
    let (sender, outgoing) = mpsc::channel(8);
    let (event_tx, mut events) = mpsc::unbounded_channel();
    let worker = tokio::spawn(run(
        fixture.config("agent"),
        fixture.trusted(),
        stopped,
        outgoing,
        || async { true },
        move |event| {
            let _ = event_tx.send(event);
        },
    ));
    next_event(&mut events, true).await;
    // Kill only this test's relay subprocess, simulating an abrupt socket loss.
    fixture.child.kill().unwrap();
    fixture.child.wait().unwrap();
    assert!(tokio::time::timeout(Duration::from_secs(4), worker)
        .await
        .unwrap()
        .unwrap()
        .is_err());
    assert!(sender
        .send(Signal {
            kind: "answer".into(),
            payload: "must-not-send".into()
        })
        .await
        .is_err());
}

#[tokio::test]
async fn credential_expiration_closes_real_tls_and_oversized_frames_are_rejected() {
    let fixture = Fixture::with_mode("agent", "quiet").await;
    let mut config = fixture.config("agent");
    config.expires = Instant::now() + Duration::from_secs(5);
    let (_stop, stopped) = watch::channel(false);
    let (_sender, outgoing) = mpsc::channel(8);
    let result = tokio::time::timeout(
        Duration::from_secs(10),
        run(
            config,
            fixture.trusted(),
            stopped,
            outgoing,
            || async { true },
            |_| {},
        ),
    )
    .await
    .unwrap();
    let error = result.unwrap_err();
    assert!(error.contains("expirou"), "Unexpected close: {error}");
    wait_file(&fixture.root.path().join("peer-closed")).await;
    let (mut write, read) = tokio::io::duplex(32768);
    write
        .write_all(("x".repeat(16385) + "\n").as_bytes())
        .await
        .unwrap();
    let mut lines = FramedRead::new(read, LinesCodec::new_with_max_length(16384));
    assert!(lines.next().await.unwrap().is_err());
}
use std::{
    io::Write,
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

struct Fixture {
    child: Child,
    root: tempfile::TempDir,
    port: u16,
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl Fixture {
    async fn new(role: &str) -> Self {
        Self::with_mode(role, "").await
    }
    async fn with_mode(role: &str, mode: &str) -> Self {
        let root = tempfile::tempdir().unwrap();
        let child = Command::new("node")
            .arg(format!(
                "{}/tests/relay_fixture.mjs",
                env!("CARGO_MANIFEST_DIR")
            ))
            .arg(root.path())
            .arg(role)
            .arg(mode)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::inherit())
            .spawn()
            .expect("Node 24 and OpenSSL are required for local TLS integration tests");
        let mut result = Self {
            child,
            root,
            port: 0,
        };
        let deadline = Instant::now() + Duration::from_secs(20);
        loop {
            if let Ok(value) = std::fs::read_to_string(result.root.path().join("port")) {
                result.port = value.parse().unwrap();
                return result;
            }
            assert!(
                result.child.try_wait().unwrap().is_none(),
                "Relay fixture stopped before listening"
            );
            assert!(Instant::now() < deadline, "Relay fixture timed out");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
    fn trusted(&self) -> native_tls::TlsConnector {
        // Trust only this test's freshly generated CA in this connector. Never alter OS trust.
        let cert = native_tls::Certificate::from_pem(
            &std::fs::read(self.root.path().join("cert.pem")).unwrap(),
        )
        .unwrap();
        native_tls::TlsConnector::builder()
            .min_protocol_version(Some(native_tls::Protocol::Tlsv12))
            .add_root_certificate(cert)
            .build()
            .unwrap()
    }
    fn config(&self, role: &str) -> WireConfig {
        WireConfig {
            host: "localhost".into(),
            port: self.port,
            role: role.into(),
            request_id: "r1".into(),
            scope: "VIEW".into(),
            token: Zeroizing::new(format!("example-{role}-test-only")),
            expires: Instant::now() + Duration::from_secs(60),
            handshake: None,
        }
    }
    fn revoke(&mut self) {
        self.child
            .stdin
            .as_mut()
            .unwrap()
            .write_all(b"revoke\n")
            .unwrap();
    }
}

fn protected_test_key(fixture: &Fixture, role: &str) -> ed25519_dalek::SigningKey {
    protected_test_seed(fixture, role, 21)
}
fn protected_test_seed(fixture: &Fixture, role: &str, seed: u8) -> ed25519_dalek::SigningKey {
    let root = fixture.root.path().join("protected-identity");
    let origin = "https://fixture.invalid";
    if role == "operator" {
        let store = crate::operator_store::Store::open(&root, origin, "u1").unwrap();
        store
            .save(&crate::operator_store::Journal {
                version: 1,
                status: "REGISTERED".into(),
                active: Some([seed; 32]),
                ..Default::default()
            })
            .unwrap();
        drop(store);
        return crate::mutual_pin::operator_key(&root, origin, "u1").unwrap();
    }
    use sha2::{Digest, Sha256};
    std::fs::create_dir_all(&root).unwrap();
    let context = format!("remotedesk-agent-key:v1:{origin}");
    let ciphertext = crate::agent_identity::dpapi(&[seed; 32], context.as_bytes(), true).unwrap();
    let path = root.join(format!("{:x}.dpapi", Sha256::digest(context.as_bytes())));
    crate::agent_identity::publish_key(&root, &path, &ciphertext).unwrap();
    crate::agent_identity::load_key(&root, origin, false).unwrap()
}

#[tokio::test]
async fn mutual_handshake_both_native_roles_verify_pinned_node_peer_over_actual_relay() {
    for role in ["agent", "operator"] {
        let fixture = Fixture::with_mode(role, "mutual").await;
        let pin = std::fs::read_to_string(fixture.root.path().join("peer-public")).unwrap();
        let key = protected_test_key(&fixture, role);
        let mut config = fixture.config(role);
        config.handshake = Some(
            crate::mutual_handshake::Handshake::new(role, "r1", "u1", "d1", key, &pin).unwrap(),
        );
        let (stop, stopped) = watch::channel(false);
        let (_sender, outgoing) = mpsc::channel(8);
        let (event_tx, mut events) = mpsc::unbounded_channel();
        let worker = tokio::spawn(run(
            config,
            fixture.trusted(),
            stopped,
            outgoing,
            || async { true },
            move |e| {
                let _ = event_tx.send(e);
            },
        ));
        tokio::time::timeout(Duration::from_secs(8), async {
            loop {
                if matches!(
                    events
                        .recv()
                        .await
                        .expect("Native handshake ended before verification"),
                    WireEvent::MutualVerified
                ) {
                    break;
                }
            }
        })
        .await
        .expect("Native mutual verification timed out");
        wait_file(&fixture.root.path().join("peer-proof-verified")).await;
        wait_file(&fixture.root.path().join("handshake-audited")).await;
        assert!(crate::session_pipeline::require_available().is_err());
        stop.send(true).unwrap();
        assert!(tokio::time::timeout(Duration::from_secs(3), worker)
            .await
            .unwrap()
            .unwrap()
            .is_ok());
        wait_file(&fixture.root.path().join("peer-closed")).await;
    }
}

#[tokio::test]
async fn mutual_handshake_rejects_forged_signature_substitution_and_wrong_trust_pin() {
    for mode in ["bad-proof", "substitution", "wrong-pin"] {
        let fixture = Fixture::with_mode("agent", mode).await;
        let pin = if mode == "wrong-pin" {
            crate::agent_identity::public_key(&ed25519_dalek::SigningKey::from_bytes(&[55; 32]))
                .unwrap()
        } else {
            std::fs::read_to_string(fixture.root.path().join("peer-public")).unwrap()
        };
        let mut config = fixture.config("agent");
        config.handshake = Some(
            crate::mutual_handshake::Handshake::new(
                "agent",
                "r1",
                "u1",
                "d1",
                protected_test_key(&fixture, "agent"),
                &pin,
            )
            .unwrap(),
        );
        let (_stop, stopped) = watch::channel(false);
        let (_sender, outgoing) = mpsc::channel(8);
        let verified = Arc::new(AtomicBool::new(false));
        let seen = verified.clone();
        let result = tokio::time::timeout(
            Duration::from_secs(8),
            run(
                config,
                fixture.trusted(),
                stopped,
                outgoing,
                || async { true },
                move |e| {
                    if matches!(e, WireEvent::MutualVerified) {
                        seen.store(true, Ordering::SeqCst)
                    }
                },
            ),
        )
        .await
        .unwrap();
        assert!(result.is_err(), "must reject {mode}");
        assert!(
            !verified.load(Ordering::SeqCst),
            "must never trust relay alone: {mode}"
        );
        wait_file(&fixture.root.path().join("peer-closed")).await;
    }
}

#[tokio::test]
async fn mutual_handshake_replayed_peer_proof_closes_native_connection() {
    let mut fixture = Fixture::with_mode("operator", "mutual").await;
    let pin = std::fs::read_to_string(fixture.root.path().join("peer-public")).unwrap();
    let mut config = fixture.config("operator");
    config.handshake = Some(
        crate::mutual_handshake::Handshake::new(
            "operator",
            "r1",
            "u1",
            "d1",
            protected_test_key(&fixture, "operator"),
            &pin,
        )
        .unwrap(),
    );
    let (_stop, stopped) = watch::channel(false);
    let (_sender, outgoing) = mpsc::channel(8);
    let (tx, mut rx) = mpsc::unbounded_channel();
    let worker = tokio::spawn(run(
        config,
        fixture.trusted(),
        stopped,
        outgoing,
        || async { true },
        move |e| {
            let _ = tx.send(e);
        },
    ));
    tokio::time::timeout(Duration::from_secs(8), async {
        loop {
            if matches!(rx.recv().await.unwrap(), WireEvent::MutualVerified) {
                break;
            }
        }
    })
    .await
    .unwrap();
    fixture
        .child
        .stdin
        .as_mut()
        .unwrap()
        .write_all(b"replay-proof\n")
        .unwrap();
    assert!(tokio::time::timeout(Duration::from_secs(3), worker)
        .await
        .unwrap()
        .unwrap()
        .is_err());
    wait_file(&fixture.root.path().join("peer-closed")).await;
}
async fn wait_file(path: &std::path::Path) -> String {
    let deadline = Instant::now() + Duration::from_secs(4);
    loop {
        if let Ok(value) = std::fs::read_to_string(path) {
            if !value.is_empty() {
                return value;
            }
        }
        assert!(
            Instant::now() < deadline,
            "Peer did not receive signal/close"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}
async fn next_event(events: &mut mpsc::UnboundedReceiver<WireEvent>, ready: bool) {
    loop {
        let event = tokio::time::timeout(Duration::from_secs(5), events.recv())
            .await
            .unwrap()
            .unwrap();
        if matches!(event, WireEvent::Ready) == ready {
            return;
        }
    }
}

#[tokio::test]
async fn native_agent_without_handshake_is_closed_when_peer_sends_plain_signaling() {
    let fixture = Fixture::new("agent").await;
    let config = fixture.config("agent");
    let tls = fixture.trusted();
    let (_stop, stopped) = watch::channel(false);
    let (sender, outgoing) = mpsc::channel(8);
    let (event_tx, mut events) = mpsc::unbounded_channel();
    let worker = tokio::spawn(run(
        config,
        tls,
        stopped,
        outgoing,
        || async { true },
        move |event| {
            let _ = event_tx.send(event);
        },
    ));
    next_event(&mut events, true).await;
    assert!(tokio::time::timeout(Duration::from_secs(4), worker)
        .await
        .unwrap()
        .unwrap()
        .is_err());
    wait_file(&fixture.root.path().join("peer-closed")).await;
    drop(sender);
}

#[tokio::test]
async fn native_operator_without_handshake_cannot_send_plain_offer() {
    let fixture = Fixture::new("operator").await;
    let (stop, stopped) = watch::channel(false);
    let (sender, outgoing) = mpsc::channel(8);
    let (event_tx, mut events) = mpsc::unbounded_channel();
    let worker = tokio::spawn(run(
        fixture.config("operator"),
        fixture.trusted(),
        stopped,
        outgoing,
        || async { true },
        move |event| {
            let _ = event_tx.send(event);
        },
    ));
    next_event(&mut events, true).await;
    sender
        .send(Signal {
            kind: "offer".into(),
            payload: "actual-rust-offer-test-only".into(),
        })
        .await
        .unwrap();
    assert!(tokio::time::timeout(Duration::from_secs(3), worker)
        .await
        .unwrap()
        .unwrap()
        .is_err());
    drop(stop);
    assert!(!fixture.root.path().join("received").exists());
    wait_file(&fixture.root.path().join("peer-closed")).await;
}

#[tokio::test]
async fn rejects_untrusted_certificate_hostname_wrong_identity_and_scope() {
    for mode in ["untrusted", "hostname", "identity", "scope"] {
        let fixture = Fixture::new("agent").await;
        let mut config = fixture.config("agent");
        let tls = if mode == "untrusted" {
            connector().unwrap()
        } else {
            fixture.trusted()
        };
        if mode == "hostname" {
            config.host = "127.0.0.1".into();
        }
        if mode == "identity" {
            config.token = Zeroizing::new("invalid-test-identity".into());
        }
        if mode == "scope" {
            config.scope = "CONTROL".into();
        }
        let (_stop, stopped) = watch::channel(false);
        let (_sender, outgoing) = mpsc::channel(8);
        let result = tokio::time::timeout(
            Duration::from_secs(8),
            run(config, tls, stopped, outgoing, || async { true }, |_| {}),
        )
        .await
        .unwrap();
        assert!(result.is_err(), "Must reject {mode}");
    }
}

#[tokio::test]
async fn local_guard_revocation_closes_tls_and_does_not_forward_invalid_signals() {
    let fixture = Fixture::with_mode("agent", "quiet").await;
    let allowed = Arc::new(AtomicBool::new(true));
    let validity = allowed.clone();
    let (_stop, stopped) = watch::channel(false);
    let (_sender, outgoing) = mpsc::channel(8);
    let (event_tx, mut events) = mpsc::unbounded_channel();
    let worker = tokio::spawn(run(
        fixture.config("agent"),
        fixture.trusted(),
        stopped,
        outgoing,
        move || {
            let current = validity.clone();
            async move { current.load(Ordering::SeqCst) }
        },
        move |event| {
            let _ = event_tx.send(event);
        },
    ));
    next_event(&mut events, true).await;
    allowed.store(false, Ordering::SeqCst);
    assert!(tokio::time::timeout(Duration::from_secs(3), worker)
        .await
        .unwrap()
        .unwrap()
        .unwrap_err()
        .contains("revogados"));
    wait_file(&fixture.root.path().join("peer-closed")).await;
    assert!(!valid_signal(
        "agent",
        &Signal {
            kind: "offer".into(),
            payload: "test".into()
        },
        true
    ));
    assert!(!valid_signal(
        "operator",
        &Signal {
            kind: "answer".into(),
            payload: "test".into()
        },
        true
    ));
    assert!(!valid_signal(
        "agent",
        &Signal {
            kind: "answer".into(),
            payload: "x".repeat(8193)
        },
        true
    ));
}
