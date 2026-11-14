use super::*;
use crate::{
    agent_pairing::PairingState, host_consent::ConsentState, revocation_sync::synchronize,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

fn request() -> Request {
    Request {
        id: "durable-test".into(),
        device_id: "device-test".into(),
        operator_id: "operator-test".into(),
        scope: "VIEW".into(),
        status: "APPROVED".into(),
        expires_at: "2026-01-01T00:00:00.000Z".into(),
    }
}

#[test]
fn restart_preserves_pending_and_confirmed_tombstones_without_restoring_consent() {
    let root = tempfile::tempdir().unwrap();
    let first = RevocationStore::default();
    first.initialize(root.path().into()).unwrap();
    first
        .record("https://test.invalid", &request(), "REVOKE")
        .unwrap();
    let second = RevocationStore::default();
    second.initialize(root.path().into()).unwrap();
    assert!(second
        .ensure_clear("https://test.invalid", "device-test", None)
        .is_err());
    assert!(second
        .ensure_clear("https://test.invalid", "device-test", Some("new-request"))
        .is_err());
    assert!(second
        .ensure_clear("https://other.invalid", "device-test", None)
        .is_ok());
    let record = second.all().unwrap()[0].0.clone();
    second.confirm(&record, "REVOKED").unwrap();
    let third = RevocationStore::default();
    third.initialize(root.path().into()).unwrap();
    assert!(third
        .ensure_clear("https://test.invalid", "device-test", Some("durable-test"))
        .is_err());
    assert!(third
        .ensure_clear("https://test.invalid", "device-test", Some("new-request"))
        .is_ok());
    let ack = fs::read_dir(root.path())
        .unwrap()
        .map(|e| e.unwrap().path())
        .find(|p| p.extension().unwrap() == "ack")
        .unwrap();
    fs::remove_file(ack).unwrap(); // Own fixture: missing receipt cannot unlock reconnection.
    third.refresh().unwrap();
    assert!(third
        .ensure_clear("https://test.invalid", "device-test", None)
        .is_err());
}

#[test]
fn corrupt_and_unwritable_storage_fail_closed_without_replacing_data() {
    let root = tempfile::tempdir().unwrap();
    let first = RevocationStore::default();
    first.initialize(root.path().into()).unwrap();
    first
        .record("https://test.invalid", &request(), "DENY")
        .unwrap();
    let intent = fs::read_dir(root.path())
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    fs::write(&intent, b"truncated-test-only").unwrap();
    let restarted = RevocationStore::default();
    assert!(restarted.initialize(root.path().into()).is_err());
    assert!(restarted
        .ensure_clear("https://other.invalid", "device-test", None)
        .is_err());
    assert_eq!(fs::read(&intent).unwrap(), b"truncated-test-only");
    let file = root.path().join("not-a-directory");
    fs::write(&file, b"test").unwrap();
    let unavailable = RevocationStore::default();
    assert!(unavailable.initialize(file).is_err());
    assert!(unavailable
        .record("https://test.invalid", &request(), "REVOKE")
        .is_err());
}

#[test]
fn failed_intent_and_confirmation_writes_deny_reconnection_after_restart() {
    for fail_confirmation in [false, true] {
        let root = tempfile::tempdir().unwrap();
        let store = RevocationStore::default();
        store.initialize(root.path().into()).unwrap();
        let origin = "https://test.invalid";
        let request = request();
        let digest = key(origin, &request);
        if fail_confirmation {
            store.record(origin, &request, "REVOKE").unwrap();
            fs::create_dir(root.path().join(format!("{digest}.ack"))).unwrap();
            let record = store.all().unwrap()[0].0.clone();
            assert!(store.confirm(&record, "REVOKED").is_err());
        } else {
            // A directory at the destination injects a real filesystem write failure.
            fs::create_dir(root.path().join(format!("{digest}.intent"))).unwrap();
            assert!(store.record(origin, &request, "REVOKE").is_err());
        }
        assert!(store.ensure_clear(origin, "device-test", None).is_err());
        let restarted = RevocationStore::default();
        assert!(restarted.initialize(root.path().into()).is_err());
        assert!(restarted
            .ensure_clear(origin, "device-test", Some("new-request"))
            .is_err());
    }
}

#[test]
fn concurrent_stop_publishes_one_complete_protected_intent() {
    let root = tempfile::tempdir().unwrap();
    let store = std::sync::Arc::new(RevocationStore::default());
    store.initialize(root.path().into()).unwrap();
    let workers: Vec<_> = (0..8)
        .map(|_| {
            let store = store.clone();
            std::thread::spawn(move || {
                store
                    .record("https://test.invalid", &request(), "REVOKE")
                    .unwrap()
            })
        })
        .collect();
    for worker in workers {
        worker.join().unwrap();
    }
    let restarted = RevocationStore::default();
    restarted.initialize(root.path().into()).unwrap();
    assert_eq!(restarted.all().unwrap().len(), 1);
    let ciphertext = fs::read(
        fs::read_dir(root.path())
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path(),
    )
    .unwrap();
    assert!(!String::from_utf8_lossy(&ciphertext).contains("durable-test"));
}

async fn api(
    status: u16,
    body: serde_json::Value,
    operator: bool,
) -> (String, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut buffer = Vec::new();
        let (header, body_received) = loop {
            let mut bytes = [0u8; 2048];
            let count = stream.read(&mut bytes).await.unwrap();
            assert!(count > 0);
            buffer.extend_from_slice(&bytes[..count]);
            if let Some(end) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
                let header = String::from_utf8(buffer[..end].to_vec()).unwrap();
                let length: usize = header
                    .lines()
                    .find_map(|line| {
                        line.to_ascii_lowercase()
                            .strip_prefix("content-length:")
                            .map(|v| v.trim().parse().unwrap())
                    })
                    .unwrap_or(0);
                if buffer.len() >= end + 4 + length {
                    break (header, buffer[end + 4..].to_vec());
                }
            }
        };
        assert!(header
            .to_ascii_lowercase()
            .contains("authorization: bearer example-session-test-only"));
        if operator {
            assert!(header.starts_with("POST /api/v1/session-requests/mine/durable-test/revoke "));
        } else {
            assert!(header.starts_with("POST /api/v1/session-requests/durable-test/decision "));
            assert_eq!(
                serde_json::from_slice::<serde_json::Value>(&body_received).unwrap()["decision"],
                "REVOKE"
            );
        }
        let body = body.to_string();
        stream.write_all(format!("HTTP/1.1 {status} Test\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes()).await.unwrap();
    });
    (origin, task)
}

#[tokio::test]
async fn pending_survives_restart_and_requires_confirmed_api_reconciliation() {
    for (status, code, expected) in [
        (200, "", true),
        (409, "CONFLICT", true),
        (409, "OTHER_CONFLICT", false),
        (401, "UNAUTHORIZED", false),
        (500, "ERROR", false),
    ] {
        let mut revoked = request();
        revoked.status = "REVOKED".into();
        let body = if status == 200 {
            serde_json::json!(revoked)
        } else {
            serde_json::json!({ "code": code })
        };
        let (origin, task) = api(status, body, false).await;
        let root = tempfile::tempdir().unwrap();
        let first = RevocationStore::default();
        first.initialize(root.path().into()).unwrap();
        first.record(&origin, &request(), "REVOKE").unwrap();
        let restarted = ConsentState::default();
        restarted
            .initialize_storage(root.path().into())
            .await
            .unwrap();
        let auth = PairingState::test_identity(&origin, "device-test");
        let credentials = auth.credentials().await.unwrap();
        assert!(restarted
            .relay_binding(&auth, "durable-test", &credentials)
            .await
            .is_err());
        assert_eq!(restarted.reconcile(&auth).await.is_ok(), expected);
        let after_restart = RevocationStore::default();
        after_restart.initialize(root.path().into()).unwrap();
        assert_eq!(
            after_restart
                .ensure_clear(&origin, "device-test", Some("new-request"))
                .is_ok(),
            expected
        );
        assert!(after_restart
            .ensure_clear(&origin, "device-test", Some("durable-test"))
            .is_err());
        assert!(restarted
            .relay_binding(&auth, "durable-test", &credentials)
            .await
            .is_err());
        task.await.unwrap();
    }
}

#[tokio::test]
async fn operator_reconciliation_uses_owner_route_and_cannot_clear_other_operator() {
    let mut revoked = request();
    revoked.status = "REVOKED".into();
    let (origin, task) = api(200, serde_json::json!(revoked), true).await;
    let store = RevocationStore::default();
    store.record(&origin, &request(), "REVOKE").unwrap();
    let auth = PairingState::test_identity(&origin, "device-test");
    let credentials = auth.credentials().await.unwrap();
    assert!(synchronize(&store, &credentials, Some("other-operator"))
        .await
        .is_err());
    assert!(store.ensure_clear(&origin, "device-test", None).is_err());
    synchronize(&store, &credentials, Some("operator-test"))
        .await
        .unwrap();
    task.await.unwrap();
}

#[tokio::test]
async fn loss_of_communication_retains_pending_intent_after_restart() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    drop(listener);
    let root = tempfile::tempdir().unwrap();
    let store = RevocationStore::default();
    store.initialize(root.path().into()).unwrap();
    store.record(&origin, &request(), "REVOKE").unwrap();
    let auth = PairingState::test_identity(&origin, "device-test");
    assert!(
        synchronize(&store, &auth.credentials().await.unwrap(), None)
            .await
            .is_err()
    );
    let restarted = RevocationStore::default();
    restarted.initialize(root.path().into()).unwrap();
    assert!(restarted
        .ensure_clear(&origin, "device-test", Some("new-request"))
        .is_err());
}
