use super::*;
use crate::mcp_agent_session::AgentPermissions;
use crate::native_lease::MonitorStamp;
use std::fs;

fn setup_local_client() -> (LocalMcp, PairingConfig, reqwest::Client) {
    let server = LocalMcp::default();
    assert_eq!(server.start(), Ok(PairingStatus::Waiting));
    let pairing = server.pairing().unwrap();
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(5))
        .build()
        .unwrap();
    (server, pairing, client)
}

async fn rpc_call(
    client: &reqwest::Client,
    pairing: &PairingConfig,
    method: &str,
    params: Value,
) -> Value {
    client
        .post(&pairing.url)
        .header(PAIRING_HEADER, pairing.key.as_str())
        .json(&json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": method,
            "params": params
        }))
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap()
}

#[tokio::test]
async fn agent_session_enforces_permissions_files_frames_and_revocation() {
    let (server, pairing, client) = setup_local_client();

    let init = rpc_call(
        &client,
        &pairing,
        "initialize",
        json!({
            "protocolVersion": VERSIONS[0],
            "clientInfo": { "name": "test-agent", "version": "1.0" }
        }),
    )
    .await;
    assert_eq!(init["result"]["protocolVersion"], VERSIONS[0]);

    // notifications/initialized returns 202 Accepted.
    let notif = client
        .post(&pairing.url)
        .header(PAIRING_HEADER, pairing.key.as_str())
        .json(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))
        .send()
        .await
        .unwrap();
    assert_eq!(notif.status(), StatusCode::ACCEPTED);

    // Authenticated tools/list exposes the stable catalog before local permissions are granted.
    let initial_list = rpc_call(&client, &pairing, "tools/list", json!({})).await;
    let initial_tools = initial_list["result"]["tools"].as_array().unwrap();
    assert_eq!(initial_tools.len(), 44);
    for tool in initial_tools {
        assert!(tool["name"].as_str().is_some_and(|n| n.starts_with("remotedesk_")));
        assert!(tool["description"].as_str().is_some_and(|d| !d.is_empty()));
        assert_eq!(tool["inputSchema"]["type"], "object");
    }

    // Before permissions are granted, calling system_info is denied.
    let denied = rpc_call(
        &client,
        &pairing,
        "tools/call",
        json!({ "name": "remotedesk_system_info", "arguments": {} }),
    )
    .await;
    assert_eq!(denied["result"]["isError"], true);

    // Grant system_info + files_read + files_write bound to temp dir, and screen_view + input_control.
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join("hello.txt"), "world").unwrap();
    fs::write(dir.path().join(".env"), "SECRET=123").unwrap();

    let session = {
        let guard = server.inner.lock().unwrap();
        guard.as_ref().unwrap().state.session.clone()
    };
    let stamp = MonitorStamp {
        id: 1,
        name: "TestMonitor".into(),
        x: -1920,
        y: 0,
        width: 1920,
        height: 1080,
    };
    session
        .set_permissions_direct(
            AgentPermissions {
                system_info: true,
                files_read: true,
                files_write: true,
                screen_view: true,
                input_control: true,
                ..Default::default()
            },
            Some(dir.path().to_path_buf()),
            Some(stamp.clone()),
            Some(vec![stamp.id, stamp.id + 1]),
            None,
        )
        .unwrap();
    assert_eq!(session.snapshot().unwrap().approved_monitors, vec![stamp.id, stamp.id + 1]);

    // tools/list remains stable, while tools/call enforces granted permissions.
    let list = rpc_call(&client, &pairing, "tools/list", json!({})).await;
    let names: Vec<&str> = list["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|t| t["name"].as_str())
        .collect();
    assert_eq!(names.len(), 44);
    assert!(names.contains(&"remotedesk_system_info"));
    assert!(names.contains(&"remotedesk_read_file"));
    assert!(names.contains(&"remotedesk_click"));
    assert!(names.contains(&"remotedesk_execute"));
    assert!(names.contains(&"remotedesk_get_permissions"));
    assert!(names.contains(&"remotedesk_browser_open"));
    #[cfg(windows)]
    {
        use std::process::Command;
        for args in [
            vec!["init", "--quiet"],
            vec!["add", "hello.txt"],
            vec!["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                "-c", "commit.gpgSign=false", "commit", "--quiet", "-m", "fixture-history"],
        ] {
            assert!(Command::new("git.exe").current_dir(dir.path()).args(args).status().unwrap().success());
        }
        fs::write(dir.path().join("hello.txt"), "world\nsecond-line\n").unwrap();
        for (name, expected) in [
            ("remotedesk_git_history", "fixture-history"),
            ("remotedesk_git_diff_summary", "hello.txt"),
        ] {
            assert!(names.contains(&name));
            let reply = rpc_call(&client, &pairing, "tools/call", json!({ "name": name })).await;
            let result: Value = serde_json::from_str(reply["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
            assert_eq!(result["success"], true);
            assert!(result["stdout"].as_str().unwrap().contains(expected));
        }
        fs::write(dir.path().join("hello.txt"), "world").unwrap();
    }

    for (name, field, value) in [
        ("remotedesk_press_key", "key", "A"),
        ("remotedesk_type", "text", "abc"),
    ] {
        let tool = initial_tools.iter().find(|tool| tool["name"] == name).unwrap();
        let schema = &tool["inputSchema"];
        assert_eq!(schema["properties"]["hwnd"]["type"], "integer");
        let required = schema["required"].as_array().unwrap();
        assert!(required.contains(&json!(field)));
        assert!(required.contains(&json!("intent")));
        assert!(!required.contains(&json!("hwnd")));

        // No real keyboard input is possible with no target or an explicitly invalid one.
        let mut arguments = json!({ "intent": "Verificar contrato do teclado" });
        arguments[field] = json!(value);
        for hwnd in [None, Some(0)] {
            if let Some(hwnd) = hwnd {
                arguments["hwnd"] = json!(hwnd);
            }
            let response = rpc_call(&client, &pairing, "tools/call", json!({
                "name": name,
                "arguments": arguments,
            })).await;
            assert_eq!(response["result"]["isError"], true);
            let payload: Value = serde_json::from_str(
                response["result"]["content"][0]["text"].as_str().unwrap(),
            ).unwrap();
            assert_eq!(payload["code"], "KEYBOARD_TARGET_REQUIRED");
            assert_eq!(payload["requiredAction"], "call_remotedesk_get_active_window");
        }
    }

    let sequence = initial_tools.iter().find(|tool| tool["name"] == "remotedesk_press_keys").unwrap();
    let schema = &sequence["inputSchema"];
    assert_eq!(schema["required"], json!(["hwnd", "keys", "intent"]));
    assert_eq!(schema["properties"]["keys"]["maxItems"], 8);
    for mut arguments in [
        json!({ "keys": ["Enter"] }),
        json!({ "hwnd": 0, "keys": ["Enter"] }),
        json!({ "hwnd": 1, "keys": [] }),
        json!({ "hwnd": 1, "keys": ["1", "2", "3", "4", "5", "6", "7", "8", "9"] }),
    ] {
        arguments["intent"] = json!("Verificar limites da sequência de teclado");
        let response = rpc_call(&client, &pairing, "tools/call", json!({
            "name": "remotedesk_press_keys",
            "arguments": arguments,
        })).await;
        assert_eq!(response["result"]["isError"], true);
        let payload: Value = serde_json::from_str(
            response["result"]["content"][0]["text"].as_str().unwrap(),
        ).unwrap();
        assert_eq!(payload["keysSent"], 0);
    }

    // Ungranted tool in catalog is still denied at tools/call time.
    let exec_denied = rpc_call(
        &client,
        &pairing,
        "tools/call",
        json!({ "name": "remotedesk_execute", "arguments": { "operationId": "disk_health_summary" } }),
    )
    .await;
    assert_eq!(exec_denied["result"]["isError"], true);

    // Accepted system_info call.
    let sys = rpc_call(
        &client,
        &pairing,
        "tools/call",
        json!({ "name": "remotedesk_system_info", "arguments": {} }),
    )
    .await;
    assert!(sys["result"]["isError"].is_null());

    // Accepted read_file call.
    let read_ok = rpc_call(
        &client,
        &pairing,
        "tools/call",
        json!({ "name": "remotedesk_read_file", "arguments": { "path": "hello.txt" } }),
    )
    .await;
    assert!(read_ok["result"]["isError"].is_null());
    assert!(read_ok["result"]["content"][0]["text"]
        .as_str()
        .unwrap()
        .contains("world"));

    // Traversal and secret file must be blocked.
    let traversal = rpc_call(
        &client,
        &pairing,
        "tools/call",
        json!({ "name": "remotedesk_read_file", "arguments": { "path": "../secret.txt" } }),
    )
    .await;
    assert_eq!(traversal["result"]["isError"], true);

    let secret = rpc_call(
        &client,
        &pairing,
        "tools/call",
        json!({ "name": "remotedesk_read_file", "arguments": { "path": ".env" } }),
    )
    .await;
    assert_eq!(secret["result"]["isError"], true);

    // Click with unknown/stale frameId is rejected.
    let stale_click = rpc_call(
        &client,
        &pairing,
        "tools/call",
        json!({
            "name": "remotedesk_click",
            "arguments": { "frameId": "frm_nonexistent", "x": 10, "y": 10 }
        }),
    )
    .await;
    assert_eq!(stale_click["result"]["isError"], true);

    // Pause control blocks input.
    session.pause_control().unwrap();
    let paused_type = rpc_call(
        &client,
        &pairing,
        "tools/call",
        json!({ "name": "remotedesk_type", "arguments": { "text": "abc", "intent": "Testar pausa de entrada" } }),
    )
    .await;
    assert_eq!(paused_type["result"]["isError"], true);
    let paused_payload: Value = serde_json::from_str(
        paused_type["result"]["content"][0]["text"].as_str().unwrap(),
    ).unwrap();
    assert_eq!(paused_payload["code"], "CONTROL_PAUSED");

    let paused_focus = rpc_call(&client, &pairing, "tools/call", json!({
        "name": "remotedesk_focus_window",
        "arguments": { "hwnd": 0, "intent": "Verificar bloqueio de foco" },
    })).await;
    let paused_payload: Value = serde_json::from_str(
        paused_focus["result"]["content"][0]["text"].as_str().unwrap(),
    ).unwrap();
    assert_eq!(paused_payload["code"], "CONTROL_PAUSED");

    // Revoking session clears permissions and blocks all agent tools.
    session.revoke();
    let after_revoke = rpc_call(
        &client,
        &pairing,
        "tools/call",
        json!({ "name": "remotedesk_system_info", "arguments": {} }),
    )
    .await;
    assert_eq!(after_revoke["result"]["isError"], true);
}

#[test]
fn reconnecting_oauth_client_keeps_grants_only_for_the_same_identity() {
    let session = AgentSessionManager::default();
    let expiry = Instant::now() + Duration::from_secs(60);
    let connect = |id: &str| session.start_or_update_client(
        "oauth", expiry, Some("test-owner".into()), Some(id.into()), None, None,
    );
    connect("client-a");
    let permission = AgentPermissions { system_info: true, ..Default::default() };
    session.set_permissions_direct(permission, None, None, None, None).unwrap();
    connect("client-a");
    assert_eq!(session.permissions(), permission);
    connect("client-b");
    assert_eq!(session.permissions(), AgentPermissions::default());
}

#[tokio::test]
async fn full_profile_is_visible_to_the_client_when_files_still_need_a_folder() {
    let (server, pairing, client) = setup_local_client();
    rpc_call(&client, &pairing, "initialize", json!({
        "protocolVersion": VERSIONS[0], "clientInfo": { "name": "profile-test" }
    })).await;
    let (session, _) = server.session_for_ui(true).unwrap();
    let catalog = rpc_call(&client, &pairing, "tools/list", json!({})).await;
    let stamp = MonitorStamp { id: 17, name: "Fixture".into(), x: 0, y: 0, width: 1920, height: 1080 };
    let permissions = AgentPermissions {
        system_info: true, processes_read: true, processes_manage: true,
        files_read: true, files_write: true, screen_view: true, input_control: true, execute_catalog: true,
    };
    let (session_id, owner) = session.with_session(|s| Ok((s.session_id.clone(), s.client.clone()))).unwrap();
    assert!(session.set_permissions_direct(permissions, None, Some(stamp.clone()), Some(vec![17, 19]), Some(("expired-session", &owner))).is_err());
    session.set_permissions_direct(permissions, None, Some(stamp), Some(vec![17, 19]), Some((&session_id, &owner))).unwrap();

    server.on_main_window_close();
    assert_eq!(server.status(), PairingStatus::Paired);
    rpc_call(&client, &pairing, "initialize", json!({ "protocolVersion": VERSIONS[0] })).await;
    let reply = rpc_call(&client, &pairing, "tools/call", json!({ "name": "remotedesk_get_permissions" })).await;
    let details: Value = serde_json::from_str(reply["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(details["permissions"], serde_json::to_value(permissions).unwrap());
    assert_eq!(details["approvedMonitors"], json!([17, 19]));
    assert_eq!(details["readiness"]["authorized"], 44);
    assert_eq!(details["readiness"]["ready"], 34);
    assert_eq!(details["readiness"]["pendingConfig"], 10);
    assert_eq!(details["authorizationState"], "authorized");
    assert_eq!(rpc_call(&client, &pairing, "tools/list", json!({})).await, catalog);
    let unauthorized_monitor = rpc_call(&client, &pairing, "tools/call", json!({
        "name": "remotedesk_select_monitor",
        "arguments": { "monitorId": 20 }
    })).await;
    let denied: Value = serde_json::from_str(unauthorized_monitor["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(denied["code"], "MONITOR_NOT_AUTHORIZED");
    let diagnostics = serde_json::to_value(server.diagnostics.snapshot()).unwrap();
    let event = diagnostics.as_array().unwrap().iter().find(|event| event["correlationId"] == denied["correlationId"]).unwrap();
    assert_eq!(event["code"], "MONITOR_NOT_AUTHORIZED");
    assert!(event["executionMs"].is_u64() && event["authorizationMs"].is_u64());
    assert!(event["identity"].is_null() && event["summary"].is_null());
    assert_eq!(session.snapshot().unwrap().approved_monitors, vec![17, 19]);

    for name in ["remotedesk_system_info", "remotedesk_processes", "remotedesk_list_apps"] {
        let reply = rpc_call(&client, &pairing, "tools/call", json!({ "name": name, "arguments": { "action": "list" } })).await;
        assert!(reply["result"]["isError"].is_null(), "{name} should be allowed");
    }
    assert!(session.resolve_workspace(None, true).is_err());
    session.revoke();
    rpc_call(&client, &pairing, "initialize", json!({ "protocolVersion": VERSIONS[0] })).await;
    let reply = rpc_call(&client, &pairing, "tools/call", json!({ "name": "remotedesk_system_info" })).await;
    assert_eq!(reply["result"]["isError"], true);
}
