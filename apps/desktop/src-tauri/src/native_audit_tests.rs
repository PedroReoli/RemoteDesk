use super::*;

fn pending() -> NativeAuditPending {
    NativeAuditPending::new(
        "https://test.invalid".into(),
        "device-test".into(),
        "request-test".into(),
        "s".repeat(43),
        2,
        true,
    )
}

#[test]
fn pending_terminal_event_survives_restart_and_confirmation() {
    let directory = tempfile::tempdir().unwrap();
    let first = NativeAuditStore::default();
    first.initialize(directory.path().into()).unwrap();
    first.record(&pending()).unwrap();
    let second = NativeAuditStore::default();
    second.initialize(directory.path().into()).unwrap();
    assert_eq!(
        second
            .cache
            .lock()
            .unwrap()
            .iter()
            .filter(|(_, ack)| !ack)
            .count(),
        1
    );
    second.confirm(&pending(), "STOPPED").unwrap();
    let third = NativeAuditStore::default();
    third.initialize(directory.path().into()).unwrap();
    assert_eq!(
        third
            .cache
            .lock()
            .unwrap()
            .iter()
            .filter(|(_, ack)| !ack)
            .count(),
        0
    );
    let ciphertext = fs::read(
        fs::read_dir(directory.path())
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path(),
    )
    .unwrap();
    assert!(!String::from_utf8_lossy(&ciphertext).contains("request-test"));
}

#[test]
fn corrupt_outbox_latches_failure_without_overwriting_evidence() {
    let directory = tempfile::tempdir().unwrap();
    let first = NativeAuditStore::default();
    first.initialize(directory.path().into()).unwrap();
    first.record(&pending()).unwrap();
    let path = fs::read_dir(directory.path())
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    fs::write(&path, b"truncated-test-only").unwrap();
    let restarted = NativeAuditStore::default();
    assert!(restarted.initialize(directory.path().into()).is_err());
    assert!(restarted.record(&pending()).is_err());
    assert_eq!(fs::read(path).unwrap(), b"truncated-test-only");
}

#[tokio::test]
async fn reconciliation_posts_terminal_event_and_confirms_pending_record() {
    use std::{
        io::{Read, Write},
        net::TcpListener,
        sync::mpsc,
        time::{Duration, Instant},
    };
    use zeroize::Zeroizing;

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let (sent, received) = mpsc::channel();
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        let mut request = Vec::new();
        while request.len() < 4096 && !request.windows(13).any(|part| part == b"MEDIA_STOPPED") {
            let mut chunk = [0u8; 1024];
            let size = stream.read(&mut chunk).unwrap();
            if size == 0 {
                break;
            }
            request.extend_from_slice(&chunk[..size]);
        }
        sent.send(String::from_utf8_lossy(&request).into_owned())
            .unwrap();
        let body = b"{\"recorded\":true,\"resolution\":\"NOT_STARTED\"}";
        let response = format!(
            "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
            body.len()
        );
        stream.write_all(response.as_bytes()).unwrap();
        stream.write_all(body).unwrap();
    });

    let origin = format!("http://{address}");
    let record = NativeAuditPending::new(
        origin.clone(),
        "device-test".into(),
        "request-test".into(),
        "r".repeat(43),
        7,
        false,
    );
    let store = NativeAuditStore::default();
    store.record(&record).unwrap();
    store
        .reconcile(&AgentCredentials {
            token: Zeroizing::new("agent-token-test-only".into()),
            origin,
            device: "device-test".into(),
            expires: Instant::now() + Duration::from_secs(60),
        })
        .await
        .unwrap();

    let request = received.recv_timeout(Duration::from_secs(2)).unwrap();
    assert!(
        request.starts_with("POST /api/v1/session-requests/request-test/native-events HTTP/1.1")
    );
    assert!(request.contains("authorization: Bearer agent-token-test-only"));
    assert!(request.contains("\"event\":\"MEDIA_STOPPED\""));
    assert_eq!(
        store
            .cache
            .lock()
            .unwrap()
            .iter()
            .filter(|(_, acknowledged)| !acknowledged)
            .count(),
        0
    );
    server.join().unwrap();
}
