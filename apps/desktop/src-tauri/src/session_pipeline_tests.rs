use crate::{capture::FrameEncoder, session_frames::*, session_input::*};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::time::{Duration, Instant};

fn frames() -> Vec<Fragment> {
    let mut seed = 123u32;
    let rgba: Vec<u8> = (0..160 * 160 * 4)
        .map(|_| {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            seed as u8
        })
        .collect();
    // This helper exercises the separate structured API test plane, whose
    // legacy fragment contract intentionally remains capped at 6144 bytes.
    encode_rgba_chunked(
        &mut FrameEncoder::new(80),
        Fragment {
            message_type: "frame".into(),
            seq: 0,
            frame_id: "fixture-1".into(),
            part: 0,
            parts: 1,
            display_id: 0,
            width: 160,
            height: 160,
            format: "jpeg".into(),
            timestamp: 123,
            data: String::new(),
        },
        &rgba,
        6144,
    )
    .unwrap()
}
const MOUSE: &str =
    r#"{"type":"input","seq":0,"device":"mouse","kind":"move","x_norm":0.5,"y_norm":1}"#;

#[test]
fn session_pipeline_jpeg_round_trip_and_real_api_contract() {
    let packets = frames();
    assert!(packets.len() > 1);
    let mut rx = FrameAssembler::default();
    let mut complete = None;
    for packet in &packets {
        complete = rx.push(packet.clone(), Instant::now()).unwrap();
    }
    let complete = complete.unwrap();
    assert_eq!((complete.width, complete.height), (160, 160));
    let image = image::load_from_memory(&STANDARD.decode(&complete.data).unwrap()).unwrap();
    assert_eq!(image.width(), 160);
    // Runs the real API validator, not a second native mock of its contract.
    let api = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../packages/api/src/services/session-data.ts");
    let script = "const {validateSessionData}=await import(require('node:url').pathToFileURL(process.argv[1]).href);const fs=require('node:fs');const state={};for(const f of JSON.parse(fs.readFileSync(0,'utf8')))if(!validateSessionData(f,'agent','VIEW',state))process.exit(2);";
    // Node's module mode supports top-level await; use imports instead of require.
    let script = script
        .replace("require('node:url')", "(await import('node:url'))")
        .replace("require('node:fs')", "(await import('node:fs'))");
    let mut child = std::process::Command::new("node")
        .args([
            "--experimental-strip-types",
            "--input-type=module",
            "-e",
            &script,
        ])
        .arg(api)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    use std::io::Write;
    child
        .stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(&packets).unwrap())
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn session_pipeline_rejects_replay_interleaving_timeout_and_disconnect() {
    let packets = frames();
    let now = Instant::now();
    let mut rx = FrameAssembler::default();
    rx.push(packets[0].clone(), now).unwrap();
    assert!(rx.push(packets[0].clone(), now).is_err());
    assert!(rx.push(packets[1].clone(), now).is_err());
    for mutate in [0, 1, 2] {
        let mut rx = FrameAssembler::default();
        rx.push(packets[0].clone(), now).unwrap();
        let mut second = packets[1].clone();
        if mutate == 0 {
            second.frame_id = "other".into();
        }
        if mutate == 1 {
            second.width += 1;
        }
        let at = if mutate == 2 {
            now + Duration::from_secs(2)
        } else {
            now
        };
        assert!(rx.push(second, at).is_err());
    }
    let mut rx = FrameAssembler::default();
    rx.push(packets[0].clone(), now).unwrap();
    rx.close();
    assert!(rx.push(packets[1].clone(), now).is_err());
}

#[test]
fn session_pipeline_rejects_bad_images_limits_and_unknown_fields() {
    let mut packet = frames()[0].clone();
    packet.parts = 1;
    packet.data = STANDARD.encode([255, 216, 1, 2, 255, 217]);
    assert!(FrameAssembler::default()
        .push(packet.clone(), Instant::now())
        .is_err());
    for mutate in [0, 1, 2, 3] {
        let mut f = packet.clone();
        match mutate {
            0 => f.width = 8192,
            1 => f.data = STANDARD.encode(vec![0; CHUNK + 1]),
            2 => f.parts = 257,
            _ => f.data = "!!!!".into(),
        }
        assert!(FrameAssembler::default().push(f, Instant::now()).is_err());
    }
    let mut value = serde_json::to_value(packet).unwrap();
    value["requestId"] = serde_json::json!("foreign");
    assert!(serde_json::from_value::<Fragment>(value).is_err());
}

#[test]
fn session_pipeline_input_requires_control_and_exact_sequence() {
    assert!(InputDecoder::default().parse(MOUSE, "VIEW").is_err());
    let mut rx = InputDecoder::default();
    match rx.parse(MOUSE, "CONTROL").unwrap() {
        NativeInput::Mouse(p) => assert_eq!(p.y_norm, 1.0),
        _ => panic!("mouse"),
    }
    let keyboard =
        r#"{"type":"input","seq":1,"device":"keyboard","kind":"type","text":"Olá","ctrl":false}"#;
    match rx.parse(keyboard, "CONTROL").unwrap() {
        NativeInput::Keyboard(p) => assert_eq!(p.text.as_deref(), Some("Olá")),
        _ => panic!("keyboard"),
    }
    assert!(rx.parse(keyboard, "CONTROL").is_err());
    let mut rx = InputDecoder::default();
    rx.close();
    assert!(rx.parse(MOUSE, "CONTROL").is_err());
}

#[test]
fn session_pipeline_rejects_unsafe_input_and_stays_disabled() {
    for json in [
        MOUSE.replace("0.5", "1.01"),
        MOUSE.replace("\"move\"", "\"execute\""),
        MOUSE.replace("\"mouse\"", "\"keyboard\""),
        MOUSE.replace("\"seq\":0", "\"seq\":2"),
        MOUSE.replace("\"kind\"", "\"shell\""),
        MOUSE.replace("\"x_norm\":0.5", "\"x_norm\":null"),
    ] {
        assert!(InputDecoder::default().parse(&json, "CONTROL").is_err());
    }
    assert!(super::require_available().is_err());
    let mut f = frames()[0].clone();
    f.width = 8192;
    f.height = 8192;
    assert!(encode_rgba(&mut FrameEncoder::default(), f, &[]).is_err());
}
