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
    let archive = directory.path().join(ARCHIVE_DIRECTORY);
    let archived_pending = fs::read_dir(&archive)
        .unwrap()
        .find_map(|entry| {
            let path = entry.ok()?.path();
            (path.extension().and_then(|value| value.to_str()) == Some("pending")).then_some(path)
        })
        .unwrap();
    let ciphertext = fs::read(archived_pending).unwrap();
    assert_eq!(
        fs::read_dir(archive)
            .unwrap()
            .filter_map(Result::ok)
            .count(),
        2
    );
    assert!(!String::from_utf8_lossy(&ciphertext).contains("request-test"));
}

#[test]
fn pending_obligation_blocks_identity_rotation_until_confirmation() {
    let store = NativeAuditStore::default();
    let record = pending();
    store.record(&record).unwrap();
    assert!(store
        .ensure_identity("https://test.invalid", "device-test")
        .is_ok());
    assert!(store
        .ensure_identity("https://other.invalid", "device-other")
        .is_err());
    assert!(store.ensure_no_unconfirmed().is_err());
    store.confirm(&record, "NOT_STARTED").unwrap();
    assert!(store.ensure_no_unconfirmed().is_ok());
}

#[test]
fn interrupted_archive_recovers_without_losing_evidence() {
    let directory = tempfile::tempdir().unwrap();
    let store = NativeAuditStore::default();
    store.initialize(directory.path().into()).unwrap();
    let record = pending();
    store.record(&record).unwrap();
    let digest = key(&record);
    let archive = directory.path().join(ARCHIVE_DIRECTORY);
    fs::create_dir(&archive).unwrap();
    write(
        directory.path(),
        &format!("{digest}.ack"),
        &Confirmation {
            key: digest.clone(),
            resolution: "STOPPED".into(),
        },
    )
    .unwrap();
    fs::rename(
        directory.path().join(format!("{digest}.ack")),
        archive.join(format!("{digest}.ack")),
    )
    .unwrap();

    store.confirm(&record, "STOPPED").unwrap();

    assert!(archive.join(format!("{digest}.pending")).is_file());
    assert!(archive.join(format!("{digest}.ack")).is_file());
    assert!(archive.join(format!("{digest}.ack.recovered")).is_file());
    assert!(store.ensure_no_unconfirmed().is_ok());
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
