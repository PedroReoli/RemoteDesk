use super::*;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

#[tokio::test]
async fn refusal_remains_local_if_api_confirmation_is_invalid() {
    let pending = request("PENDING");
    let (origin, task) = server(vec![
        (
            "GET /api/v1/session-requests/pending ",
            serde_json::json!([pending.clone()]),
            None,
        ),
        (
            "POST /api/v1/session-requests/request-test/decision ",
            serde_json::Value::Null,
            Some("DENY"),
        ),
    ])
    .await;
    let auth = PairingState::test_identity(&origin, "device-test");
    let state = ConsentState::default();
    track(&state, &auth, pending).await;
    assert!(state
        .review(&auth, "request-test", |_, _| async { Ok(false) })
        .await
        .is_err());
    assert_eq!(
        state.snapshot(&auth).await[0].local_status,
        "LOCAL_DENIED_SYNC_PENDING"
    );
    assert!(state.rows.lock().await["request-test"].stopped);
    task.await.unwrap();
}

fn request(status: &str) -> Request {
    let expires = OffsetDateTime::now_utc() + time::Duration::seconds(90);
    Request {
        id: "request-test".into(),
        device_id: "device-test".into(),
        operator_id: "operator-test".into(),
        scope: "VIEW".into(),
        status: status.into(),
        expires_at: format!(
            "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
            expires.year(),
            u8::from(expires.month()),
            expires.day(),
            expires.hour(),
            expires.minute(),
            expires.second()
        ),
    }
}
// Minimal local HTTP fixture. No real tokens, database, dialog, or transport.
async fn server(
    replies: Vec<(&'static str, serde_json::Value, Option<&'static str>)>,
) -> (String, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let task = tokio::spawn(async move {
        for (expected, payload, decision) in replies {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut bytes = Vec::new();
            let (head, body) = loop {
                let mut buffer = [0u8; 2048];
                let count = stream.read(&mut buffer).await.unwrap();
                assert!(count > 0);
                bytes.extend_from_slice(&buffer[..count]);
                if let Some(end) = bytes.windows(4).position(|w| w == b"\r\n\r\n") {
                    let head = String::from_utf8(bytes[..end].to_vec()).unwrap();
                    let length: usize = head
                        .lines()
                        .find_map(|line| {
                            line.to_ascii_lowercase()
                                .strip_prefix("content-length:")
                                .map(|v| v.trim().parse().unwrap())
                        })
                        .unwrap_or(0);
                    if bytes.len() >= end + 4 + length {
                        break (head, bytes[end + 4..].to_vec());
                    }
                }
            };
            assert!(head.starts_with(expected));
            assert!(head
                .to_ascii_lowercase()
                .contains("authorization: bearer example-session-test-only"));
            if let Some(decision) = decision {
                let body: serde_json::Value = serde_json::from_slice(&body).unwrap();
                assert_eq!(body, serde_json::json!({ "decision": decision }));
            }
            let payload = payload.to_string();
            stream.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}", payload.len()).as_bytes()).await.unwrap();
        }
    });
    (origin, task)
}
async fn track(state: &ConsentState, auth: &PairingState, request: Request) {
    let credentials = auth.credentials().await.unwrap();
    let deadline = validate(&request, &credentials).unwrap();
    state.rows.lock().await.insert(
        request.id.clone(),
        Tracked {
            entry: HostEntry {
                request,
                local_status: "PENDING".into(),
                message: String::new(),
            },
            origin: credentials.origin,
            deadline,
            auth_deadline: credentials.expires,
            stopped: false,
        },
    );
}

#[tokio::test]
async fn approve_and_deny_are_chosen_by_native_callback_and_recorded_with_api() {
    for approve in [true, false] {
        let pending = request("PENDING");
        let mut result = pending.clone();
        result.status = if approve { "APPROVED" } else { "DENIED" }.into();
        let (origin, task) = server(vec![
            (
                "GET /api/v1/session-requests/pending ",
                serde_json::json!([pending.clone()]),
                None,
            ),
            (
                "POST /api/v1/session-requests/request-test/decision ",
                serde_json::json!(result),
                Some(if approve { "APPROVE" } else { "DENY" }),
            ),
        ])
        .await;
        let auth = PairingState::test_identity(&origin, "device-test");
        let state = ConsentState::default();
        track(&state, &auth, pending).await;
        state
            .review(&auth, "request-test", |shown, shown_origin| async move {
                assert_eq!(shown.operator_id, "operator-test");
                assert_eq!(shown.scope, "VIEW");
                assert_eq!(shown_origin, origin);
                Ok(approve)
            })
            .await
            .unwrap();
        let rows = state.snapshot(&auth).await;
        let credentials = auth.credentials().await.unwrap();
        assert_eq!(
            state
                .relay_binding(&auth, "request-test", &credentials)
                .await
                .is_ok(),
            approve
        );
        assert_eq!(
            rows[0].local_status,
            if approve {
                "APPROVED_TRANSPORT_BLOCKED"
            } else {
                "DENIED"
            }
        );
        task.await.unwrap();
    }
}

#[tokio::test]
async fn changed_action_and_foreign_device_are_rejected_before_prompt() {
    let pending = request("PENDING");
    let mut changed = pending.clone();
    changed.scope = "CONTROL".into();
    let (origin, task) = server(vec![(
        "GET /api/v1/session-requests/pending ",
        serde_json::json!([changed]),
        None,
    )])
    .await;
    let auth = PairingState::test_identity(&origin, "device-test");
    let state = ConsentState::default();
    track(&state, &auth, pending.clone()).await;
    let result = state
        .review(&auth, "request-test", |_, _| async {
            panic!("Changed action must not be shown or approved")
        })
        .await;
    assert!(result.unwrap_err().contains("alterado"));
    let credentials = auth.credentials().await.unwrap();
    let mut foreign = pending.clone();
    foreign.device_id = "other-device".into();
    assert!(validate(&foreign, &credentials).is_err());
    let mut expired = pending;
    expired.expires_at = "2000-01-01T00:00:00Z".into();
    assert!(validate(&expired, &credentials).is_err());
    task.await.unwrap();
}

#[tokio::test]
async fn local_stop_during_prompt_wins_without_waiting_for_auth_or_network() {
    let pending = request("PENDING");
    let (origin, task) = server(vec![(
        "GET /api/v1/session-requests/pending ",
        serde_json::json!([pending.clone()]),
        None,
    )])
    .await;
    let auth = PairingState::test_identity(&origin, "device-test");
    let state = ConsentState::default();
    track(&state, &auth, pending).await;
    let result = state
        .review(&auth, "request-test", |_, _| async {
            let rows = state
                .revoke(&PairingState::default(), "request-test")
                .await
                .unwrap();
            assert_eq!(rows[0].local_status, "LOCAL_REVOKED_SYNC_PENDING");
            Ok(true)
        })
        .await;
    assert!(result.unwrap_err().contains("encerrado localmente"));
    assert_eq!(
        state.snapshot(&auth).await[0].local_status,
        "LOCAL_REVOKED_SYNC_PENDING"
    );
    assert!(state
        .relay_binding(&auth, "request-test", &auth.credentials().await.unwrap())
        .await
        .is_err());
    task.await.unwrap();
}

#[tokio::test]
async fn identity_cleared_during_dialog_prevents_approval() {
    let pending = request("PENDING");
    let (origin, task) = server(vec![(
        "GET /api/v1/session-requests/pending ",
        serde_json::json!([pending.clone()]),
        None,
    )])
    .await;
    let auth = PairingState::test_identity(&origin, "device-test");
    let state = ConsentState::default();
    track(&state, &auth, pending).await;
    assert!(state
        .review(&auth, "request-test", |_, _| async {
            auth.clear_test_identity().await;
            Ok(true)
        })
        .await
        .unwrap_err()
        .contains("expirou"));
    assert_eq!(
        state.snapshot(&auth).await[0].local_status,
        "IDENTITY_UNVERIFIED_BLOCKED"
    );
    task.await.unwrap();
}

#[tokio::test]
async fn revocation_is_sent_with_native_credentials_and_confirmed() {
    let pending = request("PENDING");
    let mut revoked = pending.clone();
    revoked.status = "REVOKED".into();
    let (origin, task) = server(vec![(
        "POST /api/v1/session-requests/request-test/decision ",
        serde_json::json!(revoked),
        Some("REVOKE"),
    )])
    .await;
    let auth = PairingState::test_identity(&origin, "device-test");
    let state = ConsentState::default();
    track(&state, &auth, pending).await;
    assert_eq!(
        state.revoke(&auth, "request-test").await.unwrap()[0].local_status,
        "REVOKED"
    );
    task.await.unwrap();
}

#[tokio::test]
async fn failed_storage_still_stops_local_consent_and_rejects_rejoin() {
    let auth = PairingState::test_identity("https://test.invalid", "device-test");
    let state = ConsentState::default();
    track(&state, &auth, request("APPROVED")).await;
    state
        .rows
        .lock()
        .await
        .get_mut("request-test")
        .unwrap()
        .entry
        .local_status = "APPROVED_TRANSPORT_BLOCKED".into();
    let credentials = auth.credentials().await.unwrap();
    assert!(state
        .relay_binding(&auth, "request-test", &credentials)
        .await
        .is_ok());
    let root = tempfile::tempdir().unwrap();
    let invalid_directory = root.path().join("file-instead-of-directory");
    std::fs::write(&invalid_directory, b"own-test-fixture").unwrap();
    assert!(state
        .initialize_storage(invalid_directory.clone())
        .await
        .is_err());
    assert!(state.revoke(&auth, "request-test").await.is_err());
    assert!(state.rows.lock().await["request-test"].stopped);
    assert!(state
        .relay_binding(&auth, "request-test", &credentials)
        .await
        .is_err());
    let restarted = ConsentState::default();
    assert!(restarted
        .initialize_storage(invalid_directory)
        .await
        .is_err());
    assert!(restarted
        .relay_binding(&auth, "request-test", &credentials)
        .await
        .is_err());
}
