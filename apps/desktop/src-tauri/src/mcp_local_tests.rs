use super::*;

#[tokio::test]
async fn keep_in_tray_is_default_and_explicit_stop_still_wins() {
    let server = LocalMcp::default();
    assert_eq!(server.start(), Ok(PairingStatus::Waiting));
    server.on_main_window_close();
    assert_eq!(server.status(), PairingStatus::Waiting);
    server.stop();
    assert_eq!(server.status(), PairingStatus::Off);

    server.stop_on_window_close.store(true, Ordering::Release);
    assert_eq!(server.start(), Ok(PairingStatus::Waiting));
    server.on_main_window_close();
    assert_eq!(server.status(), PairingStatus::Off);
}

#[cfg(windows)]
#[tokio::test]
async fn oauth_client_resumes_across_orderly_exit_and_revocation_wins() {
    let introspection = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .unwrap();
    let introspection_url = format!("http://{}/introspect", introspection.local_addr().unwrap());
    let introspection_task = tokio::spawn(async move {
        axum::serve(
            introspection,
            Router::new().route(
                "/introspect",
                post(|body: String| async move {
                    let client_id = if body.starts_with("token=fixture-a&") {
                        "client-a"
                    } else {
                        "client-b"
                    };
                    Json(json!({
                        "active": true, "iss": "https://auth.example.invalid",
                        "sub": "fixture-owner", "aud": "https://desk.example.invalid/mcp",
                        "scope": "remotedesk:diagnostics", "client_id": client_id
                    }))
                }),
            ),
        )
        .await
        .unwrap();
    });
    let web = || {
        WebAccess::new_builtin(
            "https://desk.example.invalid/mcp",
            0,
            "https://auth.example.invalid",
            &introspection_url,
            "fixture-server",
            "fixture-secret",
            "fixture-owner",
        )
        .unwrap()
    };
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("test-grant.dpapi");
    let new_server = || LocalMcp {
        resume_store: Some(ResumeStore(file.clone())),
        ..Default::default()
    };
    let server = new_server();
    server.start_on(Some(web())).unwrap();
    let url = |server: &LocalMcp| {
        server
            .inner
            .lock()
            .unwrap()
            .as_ref()
            .unwrap()
            .pairing
            .url
            .clone()
    };
    let http = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap();
    let call = |server: &LocalMcp, bearer: &str, method: &str, params: Value| {
        let request = http.post(url(server)).bearer_auth(bearer).json(&json!({
            "jsonrpc": "2.0", "id": 1, "method": method, "params": params
        }));
        async move { request.send().await.unwrap().json::<Value>().await.unwrap() }
    };
    let first = call(&server, "fixture-a", "initialize", json!({})).await;
    assert_eq!(
        first["result"]["serverInfo"]["version"],
        env!("CARGO_PKG_VERSION")
    );
    let (session, _) = server.session_for_ui(true).unwrap();
    session
        .set_permissions_direct(
            crate::mcp_agent_session::AgentPermissions {
                system_info: true,
                ..Default::default()
            },
            None,
            None,
            None,
            None,
        )
        .unwrap();
    server
        .remember_authorization(&session, Some(true), vec![])
        .unwrap();
    server.on_main_window_close();

    assert_eq!(
        call(&server, "fixture-b", "initialize", json!({})).await["error"]["code"],
        -32001
    );
    let catalog = call(&server, "fixture-a", "tools/list", json!({})).await;
    assert_eq!(catalog["result"]["tools"], json!(all_tools()));
    let system_info = json!({ "name": "remotedesk_system_info" });
    let allowed = call(&server, "fixture-a", "tools/call", system_info.clone()).await;
    assert!(allowed["result"]["content"].is_array());
    assert!(allowed["result"]["isError"].is_null());
    let previous_id = session.snapshot().unwrap().session_id;
    let original_expiry = session.with_session(|s| Ok(s.expires)).unwrap();
    server.stop_for_exit().unwrap();
    assert!(file.is_file());
    let reopened = new_server();
    reopened.start_on(Some(web())).unwrap();
    assert_eq!(
        call(&reopened, "fixture-b", "initialize", json!({})).await["error"]["code"],
        -32001
    );
    assert!(file.is_file());
    assert!(call(&reopened, "fixture-a", "initialize", json!({})).await["result"].is_object());
    assert!(!file.exists());
    let (session, _) = reopened.session_for_ui(true).unwrap();
    assert_ne!(session.snapshot().unwrap().session_id, previous_id);
    assert!(
        session.with_session(|s| Ok(s.expires)).unwrap()
            <= original_expiry + Duration::from_millis(2)
    );
    let allowed = call(&reopened, "fixture-a", "tools/call", system_info.clone()).await;
    assert!(allowed["result"]["isError"].is_null());
    session.revoke();
    reopened.forget_resume().unwrap();
    let denied = call(&reopened, "fixture-a", "tools/call", system_info).await;
    assert_eq!(denied["result"]["isError"], true);
    reopened.stop_for_exit().unwrap();
    assert!(!file.exists());
    introspection_task.abort();
}

#[tokio::test]
async fn web_mode_advertises_oauth_and_rejects_loopback_key() {
    let server = LocalMcp::default();
    assert_eq!(
        server.start_on(Some(WebAccess::fixture())),
        Ok(PairingStatus::Waiting)
    );
    assert!(server.pairing().is_none());
    assert!(server.start().is_err());
    let (url, key) = {
        let current = server.inner.lock().unwrap();
        let endpoint = current.as_ref().unwrap();
        (endpoint.pairing.url.clone(), endpoint.pairing.key.clone())
    };
    let client = reqwest::Client::builder().no_proxy().build().unwrap();
    let metadata = reqwest::Url::parse(&url)
        .unwrap()
        .join(METADATA_PATH)
        .unwrap();
    let metadata = client
        .get(metadata)
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();
    assert_eq!(metadata["resource"], "https://desk.example.invalid/mcp");
    assert_eq!(
        metadata["authorization_servers"][0],
        "https://auth.example.invalid"
    );
    let response = client
        .post(url)
        .header(PAIRING_HEADER, key)
        .json(&json!({"jsonrpc":"2.0","id":1,"method":"initialize"}))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    assert!(response.headers()[header::WWW_AUTHENTICATE]
        .to_str()
        .unwrap()
        .contains(METADATA_PATH));
}

#[tokio::test]
async fn endpoint_discovers_only_diagnostics_and_revokes_access() {
    let server = LocalMcp::default();
    assert_eq!(server.start(), Ok(PairingStatus::Waiting));
    let pairing = server.pairing().unwrap();
    let url = &pairing.url;
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap();
    let call = |method, params| {
        client
            .post(url)
            .header(PAIRING_HEADER, pairing.key.as_str())
            .json(&json!({
                "jsonrpc": "2.0", "id": 1, "method": method, "params": params,
            }))
    };
    let list = || call("tools/list", json!({}));
    let read = || call("tools/call", json!({ "name": "remotedesk_status" }));
    assert_eq!(
        client
            .post(url)
            .json(&json!({}))
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        list()
            .header(header::ORIGIN, "https://example.invalid")
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        list()
            .header(header::HOST, "example.invalid")
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        client
            .post(format!("{url}x"))
            .send()
            .await
            .unwrap()
            .status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        list().send().await.unwrap().json::<Value>().await.unwrap()["error"]["code"],
        -32000
    );
    let initialize = call("initialize", json!({ "protocolVersion": VERSIONS[0] }));
    assert_eq!(
        initialize
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap()["result"]["protocolVersion"],
        VERSIONS[0]
    );
    assert_eq!(server.status(), PairingStatus::Paired);
    let tools = list().send().await.unwrap().json::<Value>().await.unwrap();
    assert_eq!(tools["result"]["tools"].as_array().unwrap().len(), 44);
    assert_eq!(tools["result"]["tools"][0]["name"], "remotedesk_status");
    assert_eq!(server.status(), PairingStatus::Paired);
    let response = read().send().await.unwrap();
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    assert!(
        response.json::<Value>().await.unwrap()["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains(env!("CARGO_PKG_VERSION"))
    );
    server.stop();
    assert_eq!(server.status(), PairingStatus::Off);
    assert!(server.pairing().is_none());
    if let Ok(response) = read().send().await {
        assert_eq!(response.status(), StatusCode::GONE);
    }
    assert_eq!(server.start(), Ok(PairingStatus::Waiting));
    assert!(server.pairing().unwrap().key != pairing.key);
}
