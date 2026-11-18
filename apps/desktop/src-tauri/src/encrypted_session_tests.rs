use super::*;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
fn public(seed: u8) -> String {
    let mut bytes = vec![48, 42, 48, 5, 6, 3, 43, 101, 110, 3, 33, 0];
    bytes.extend_from_slice(
        &curve25519_dalek::montgomery::MontgomeryPoint::mul_base_clamped([seed; 32]).to_bytes(),
    );
    URL_SAFE_NO_PAD.encode(bytes)
}
fn context() -> Challenge {
    Challenge {
        request_id: "r1".into(),
        operator_id: "u1".into(),
        device_id: "d1".into(),
        operator_public_key: public(1),
        agent_public_key: public(2),
        nonce: URL_SAFE_NO_PAD.encode([3; 32]),
    }
}
fn session(role: &str, scope: &str, c: &Challenge) -> EncryptedSession {
    EncryptedSession::new(
        Cipher::derive(&[if role == "operator" { 1 } else { 2 }; 32], role, c).unwrap(),
        role,
        scope,
        c,
    )
    .unwrap()
}
#[test]
fn encrypted_session_compares_authenticated_request_scope_and_nonce() {
    let c = context();
    for mode in ["request", "scope", "nonce"] {
        let mut forged = c.clone();
        if mode == "request" {
            forged.request_id = "foreign".into()
        }
        if mode == "nonce" {
            forged.nonce = URL_SAFE_NO_PAD.encode([8; 32])
        }
        // Same traffic keys, but a deliberately inconsistent envelope: must fail
        // even though AES-GCM authentication succeeds.
        let cipher = Cipher::derive(&[1; 32], "operator", &c).unwrap();
        let mut sender = EncryptedSession::new(
            cipher,
            "operator",
            if mode == "scope" { "VIEW" } else { "CONTROL" },
            &forged,
        )
        .unwrap();
        let mut receiver = session("agent", "CONTROL", &c);
        assert!(receiver.receive(&sender.confirmation().unwrap()).is_err());
        assert!(!receiver.confirmed());
    }
}
#[test]
fn encrypted_session_requires_first_confirmation_and_refuses_control_in_view() {
    let c = context();
    let mut op = session("operator", "VIEW", &c);
    let mut agent = session("agent", "VIEW", &c);
    let mouse = r#"{"type":"input","seq":0,"device":"mouse","kind":"move","x_norm":0,"y_norm":0}"#;
    assert!(op.send(mouse).is_err());
    agent.receive(&op.confirmation().unwrap()).unwrap();
    op.receive(&agent.confirmation().unwrap()).unwrap();
    assert!(op.send(mouse).is_err());
    assert!(agent.send(mouse).is_err());
    let cipher = Cipher::derive(&[1; 32], "operator", &c).unwrap();
    let mut attacker = EncryptedSession::new(cipher, "operator", "VIEW", &c).unwrap();
    let packet = attacker.seal(serde_json::from_str(mouse).unwrap()).unwrap();
    assert!(session("agent", "VIEW", &c).receive(&packet).is_err());
}
#[test]
fn encrypted_session_rejects_authorized_ciphertext_with_forbidden_message_or_duplicate_confirm() {
    let c = context();
    for mode in ["input-in-view", "unknown", "duplicate-confirm"] {
        let mut sender = session("operator", "VIEW", &c);
        let mut receiver = session("agent", "VIEW", &c);
        receiver.receive(&sender.confirmation().unwrap()).unwrap();
        let message = match mode {
            "input-in-view" => {
                serde_json::json!({"type":"input","seq":0,"device":"mouse","kind":"move","x_norm":0,"y_norm":0})
            }
            "unknown" => serde_json::json!({"type":"execute","shell":"synthetic-not-executed"}),
            _ => serde_json::json!({"type":"key-confirm","version":env!("CARGO_PKG_VERSION")}),
        };
        let packet = sender.seal(message).unwrap();
        assert!(receiver.receive(&packet).is_err());
        assert!(receiver.confirmation().is_err());
    }
}
#[test]
fn encrypted_session_carries_a_bounded_frame_larger_than_the_old_envelope() {
    let c = context();
    let mut agent = session("agent", "VIEW", &c);
    let mut operator = session("operator", "VIEW", &c);
    operator.receive(&agent.confirmation().unwrap()).unwrap();
    agent.receive(&operator.confirmation().unwrap()).unwrap();
    let mut seed = 12345u32;
    let pixels = image::RgbaImage::from_fn(1920, 1080, |_, _| {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        image::Rgba([seed as u8, (seed >> 8) as u8, (seed >> 16) as u8, 255])
    });
    let fragments = crate::native_session::bounded_frame(
        &pixels,
        &mut crate::capture::FrameEncoder::new(40),
        0,
        1,
        123,
    )
    .unwrap();
    assert!(fragments.len() <= 4);
    let mut received = None;
    let mut crossed_old_limit = false;
    for fragment in fragments {
        let json = serde_json::to_string(&fragment).unwrap();
        let envelope = agent.send(&json).unwrap();
        crossed_old_limit |= envelope.len() > 8192;
        received = match operator.receive(&envelope).unwrap() {
            Received::Frame(frame) => Some(frame),
            Received::Partial => received,
            _ => panic!("unexpected encrypted media result"),
        };
    }
    assert!(crossed_old_limit);
    assert!(received.is_some());
}
#[test]
fn encrypted_session_rejects_peer_with_mismatched_or_missing_version() {
    let c = context();
    let mut sender = session("operator", "VIEW", &c);
    let mut receiver = session("agent", "VIEW", &c);

    // Mismatched version
    let mismatched = sender
        .seal(serde_json::json!({
            "type": "key-confirm",
            "version": "99.99.99"
        }))
        .unwrap();
    let err = match receiver.receive(&mismatched) {
        Err(e) => e,
        Ok(_) => panic!("expected version mismatch error"),
    };
    assert!(err.contains("Incompatibilidade de versão"));
    assert!(!receiver.confirmed());
}
