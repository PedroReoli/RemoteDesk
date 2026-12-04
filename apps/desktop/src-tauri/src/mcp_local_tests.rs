use super::*;

#[tokio::test]
async fn keep_in_tray_is_opt_in_and_explicit_stop_still_wins() {
    let server = LocalMcp::default();
    assert_eq!(server.start(), Ok(PairingStatus::Waiting));
    server.on_main_window_close();
    assert_eq!(server.status(), PairingStatus::Off);

    server.keep_in_tray.store(true, Ordering::Release);
    assert_eq!(server.start(), Ok(PairingStatus::Waiting));
    server.on_main_window_close();
    assert_eq!(server.status(), PairingStatus::Waiting);
    server.stop();
    assert_eq!(server.status(), PairingStatus::Off);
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
    assert_eq!(tools["result"]["tools"].as_array().unwrap().len(), 42);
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
