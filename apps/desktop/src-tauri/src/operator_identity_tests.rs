use super::*;
use crate::operator_store::Journal;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use ed25519_dalek::{pkcs8::DecodePublicKey, Signature, Verifier, VerifyingKey};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

fn login_reply() -> serde_json::Value {
    let exp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        + 900;
    let payload = URL_SAFE_NO_PAD
        .encode(serde_json::json!({"sub":"operator-test","role":"OPERATOR","exp":exp}).to_string());
    serde_json::json!({"accessToken":format!("fixture.{payload}.test-only"),"expiresIn":900})
}
async fn server(
    replies: Vec<(&'static str, u16, serde_json::Value)>,
) -> (String, tokio::task::JoinHandle<Vec<serde_json::Value>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move {
        let mut bodies = Vec::new();
        for (expected, code, reply) in replies {
            let (mut socket, _) =
                tokio::time::timeout(std::time::Duration::from_secs(5), listener.accept())
                    .await
                    .unwrap()
                    .unwrap();
            let mut bytes = Vec::new();
            let body = loop {
                let mut chunk = [0; 4096];
                let n = socket.read(&mut chunk).await.unwrap();
                assert!(n > 0);
                bytes.extend_from_slice(&chunk[..n]);
                assert!(bytes.len() < 32768);
                if let Some(end) = bytes.windows(4).position(|x| x == b"\r\n\r\n") {
                    let header = String::from_utf8_lossy(&bytes[..end]);
                    assert!(header.starts_with(expected));
                    let len: usize = header
                        .lines()
                        .find_map(|l| {
                            l.to_lowercase()
                                .strip_prefix("content-length:")
                                .map(|s| s.trim().parse().unwrap())
                        })
                        .unwrap();
                    if bytes.len() >= end + 4 + len {
                        break serde_json::from_slice::<serde_json::Value>(
                            &bytes[end + 4..end + 4 + len],
                        )
                        .unwrap();
                    }
                }
            };
            bodies.push(body);
            let text = reply.to_string();
            socket.write_all(format!("HTTP/1.1 {code} Test\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{text}",text.len()).as_bytes()).await.unwrap();
        }
        bodies
    });
    (base, task)
}

#[tokio::test]
async fn operator_identity_register_and_rotate_persist_dpapi_and_match_backend_proof() {
    let root = tempfile::tempdir().unwrap();
    let (base, task) = server(vec![
        ("POST /api/v1/auth/login ", 200, login_reply()),
        (
            "POST /api/v1/operator-identity/ ",
            200,
            serde_json::json!({"version":1}),
        ),
        ("POST /api/v1/auth/login ", 200, login_reply()),
        (
            "POST /api/v1/operator-identity/ ",
            200,
            serde_json::json!({"version":2}),
        ),
    ])
    .await;
    let first = register(
        root.path(),
        &base,
        "test@example.invalid",
        "fixture-password",
        0,
    )
    .await
    .unwrap();
    let second = register(
        root.path(),
        &base,
        "test@example.invalid",
        "fixture-password",
        1,
    )
    .await
    .unwrap();
    assert_ne!(first.fingerprint, second.fingerprint);
    assert_eq!((second.version, second.status.as_str()), (2, "REGISTERED"));
    let bodies = task.await.unwrap();
    for (index, expected) in [(1, 0), (3, 1)] {
        let b = &bodies[index];
        let public = b["publicKey"].as_str().unwrap();
        let key =
            VerifyingKey::from_public_key_der(&URL_SAFE_NO_PAD.decode(public).unwrap()).unwrap();
        let sig = Signature::from_slice(
            &URL_SAFE_NO_PAD
                .decode(b["signature"].as_str().unwrap())
                .unwrap(),
        )
        .unwrap();
        let message = proof("operator-test", expected, public);
        assert!(key.verify(message.as_bytes(), &sig).is_ok());
        assert!(key
            .verify(proof("another-account", expected, public).as_bytes(), &sig)
            .is_err());
    }
    let store = Store::open(root.path(), &base, "operator-test").unwrap();
    let restored = store.load().unwrap();
    assert_eq!(
        status(&base, "operator-test", &restored)
            .unwrap()
            .fingerprint,
        second.fingerprint
    );
    for entry in std::fs::read_dir(root.path()).unwrap() {
        let entry = entry.unwrap();
        if entry.path().extension().is_some_and(|x| x == "dpapi") {
            let bytes = std::fs::read(entry.path()).unwrap();
            assert!(!bytes
                .windows(32)
                .any(|w| w == restored.active.as_ref().unwrap()));
            assert!(!String::from_utf8_lossy(&bytes).contains("fixture-password"));
        }
    }
}

#[tokio::test]
async fn operator_identity_bad_response_keeps_candidate_pending_after_restart() {
    let root = tempfile::tempdir().unwrap();
    let (base, task) = server(vec![
        ("POST /api/v1/auth/login ", 200, login_reply()),
        (
            "POST /api/v1/operator-identity/ ",
            200,
            serde_json::json!({"version":99}),
        ),
    ])
    .await;
    assert!(register(
        root.path(),
        &base,
        "test@example.invalid",
        "fixture-password",
        0
    )
    .await
    .is_err());
    task.await.unwrap();
    let store = Store::open(root.path(), &base, "operator-test").unwrap();
    let restored = store.load().unwrap();
    assert_eq!(restored.status, "REGISTER_PENDING");
    assert!(restored.candidate.is_some());
    assert!(restored.active.is_none());
}

#[tokio::test]
async fn operator_identity_revoke_stops_locally_even_if_login_fails() {
    let root = tempfile::tempdir().unwrap();
    let (base, task) = server(vec![(
        "POST /api/v1/auth/login ",
        401,
        serde_json::json!({"error":"never echo fixture-password"}),
    )])
    .await;
    {
        let store = Store::open(root.path(), &base, "operator-test").unwrap();
        store
            .save(&Journal {
                status: "REGISTERED".into(),
                active: Some([3; 32]),
                version: 1,
                ..Default::default()
            })
            .unwrap();
    }
    let error = revoke(
        root.path(),
        &base,
        "operator-test",
        "test@example.invalid",
        "fixture-password",
    )
    .await
    .err()
    .unwrap();
    assert!(!error.contains("fixture-password"));
    task.await.unwrap();
    let store = Store::open(root.path(), &base, "operator-test").unwrap();
    assert_eq!(store.load().unwrap().status, "REVOKE_PENDING");
}

#[tokio::test]
async fn operator_identity_confirmed_revoke_erases_seeds_only_after_ack() {
    let root = tempfile::tempdir().unwrap();
    let (base, task) = server(vec![
        ("POST /api/v1/auth/login ", 200, login_reply()),
        (
            "POST /api/v1/operator-identity/revoke ",
            200,
            serde_json::json!({"status":"revoked"}),
        ),
    ])
    .await;
    {
        let store = Store::open(root.path(), &base, "operator-test").unwrap();
        store
            .save(&Journal {
                status: "REGISTERED".into(),
                active: Some([3; 32]),
                version: 1,
                ..Default::default()
            })
            .unwrap();
    }
    assert_eq!(
        revoke(
            root.path(),
            &base,
            "operator-test",
            "test@example.invalid",
            "fixture-password"
        )
        .await
        .unwrap()
        .status,
        "REVOKED"
    );
    task.await.unwrap();
    let store = Store::open(root.path(), &base, "operator-test").unwrap();
    let j = store.load().unwrap();
    assert!(j.active.is_none());
    assert!(j.candidate.is_none());
}

#[test]
fn operator_identity_store_isolated_locked_and_corrupt_data_not_overwritten() {
    let root = tempfile::tempdir().unwrap();
    let store = Store::open(root.path(), "https://a.invalid", "user-a").unwrap();
    store
        .save(&Journal {
            status: "REGISTERED".into(),
            active: Some([7; 32]),
            version: 1,
            ..Default::default()
        })
        .unwrap();
    assert!(Store::open(root.path(), "https://a.invalid", "user-a").is_err());
    assert_eq!(
        Store::open(root.path(), "https://b.invalid", "user-a")
            .unwrap()
            .load()
            .unwrap()
            .status,
        "NOT_REGISTERED"
    );
    assert_eq!(
        Store::open(root.path(), "https://a.invalid", "user-b")
            .unwrap()
            .load()
            .unwrap()
            .status,
        "NOT_REGISTERED"
    );
    let path = std::fs::read_dir(root.path())
        .unwrap()
        .map(|e| e.unwrap().path())
        .find(|p| p.extension().is_some_and(|e| e == "dpapi"))
        .unwrap();
    std::fs::write(&path, b"corrupt").unwrap();
    assert!(store.load().is_err());
    assert_eq!(std::fs::read(path).unwrap(), b"corrupt");
    assert!(secure_origin("http://localhost:3001").is_err());
    assert!(secure_origin("https://a.invalid/path").is_err());
    assert!(secure_origin("https://a.invalid").is_ok());
}

#[tokio::test]
async fn operator_identity_unknown_server_result_reuses_candidate_and_stays_blocked_on_conflict() {
    let root = tempfile::tempdir().unwrap();
    let (base, task) = server(vec![
        ("POST /api/v1/auth/login ", 200, login_reply()),
        (
            "POST /api/v1/operator-identity/ ",
            500,
            serde_json::json!({"error":"test only"}),
        ),
        ("POST /api/v1/auth/login ", 200, login_reply()),
        (
            "POST /api/v1/operator-identity/ ",
            409,
            serde_json::json!({"code":"CONFLICT"}),
        ),
    ])
    .await;
    assert!(register(
        root.path(),
        &base,
        "test@example.invalid",
        "fixture-password",
        0
    )
    .await
    .is_err());
    assert!(register(
        root.path(),
        &base,
        "test@example.invalid",
        "fixture-password",
        0
    )
    .await
    .is_err());
    let bodies = task.await.unwrap();
    assert_eq!(bodies[1]["publicKey"], bodies[3]["publicKey"]);
    let store = Store::open(root.path(), &base, "operator-test").unwrap();
    let j = store.load().unwrap();
    assert_eq!(j.status, "REGISTER_PENDING");
    assert!(j.active.is_none());
}

#[tokio::test]
async fn operator_identity_revoke_requires_matching_account_and_retains_pending_block() {
    let root = tempfile::tempdir().unwrap();
    let (base, task) = server(vec![("POST /api/v1/auth/login ", 200, login_reply())]).await;
    assert!(revoke(
        root.path(),
        &base,
        "another-account",
        "test@example.invalid",
        "fixture-password"
    )
    .await
    .is_err());
    task.await.unwrap();
    let store = Store::open(root.path(), &base, "another-account").unwrap();
    assert_eq!(store.load().unwrap().status, "REVOKE_PENDING");
    let occupied = root.path().join("occupied-file");
    std::fs::write(&occupied, b"preserve existing data").unwrap();
    assert!(Store::open(&occupied, &base, "test").is_err());
    assert_eq!(std::fs::read(occupied).unwrap(), b"preserve existing data");
}
