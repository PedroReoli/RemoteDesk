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
        let guard = server.0.lock().unwrap();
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
        )
        .unwrap();

    // Now tools/list announces the granted tools.
    let list = rpc_call(&client, &pairing, "tools/list", json!({})).await;
    let names: Vec<&str> = list["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|t| t["name"].as_str())
        .collect();
    assert!(names.contains(&"remotedesk_system_info"));
    assert!(names.contains(&"remotedesk_read_file"));
    assert!(names.contains(&"remotedesk_click"));
    assert!(!names.contains(&"remotedesk_execute"));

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
        json!({ "name": "remotedesk_type", "arguments": { "text": "abc" } }),
    )
    .await;
    assert_eq!(paused_type["result"]["isError"], true);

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
