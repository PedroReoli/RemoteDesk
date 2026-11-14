use domus_remotedesk_lib::capture::display::{get_monitor_geometry, list_all_monitors};
use domus_remotedesk_lib::capture::encoder::FrameEncoder;
use domus_remotedesk_lib::capture::engine::{CaptureConfig, CaptureManager};
use domus_remotedesk_lib::input::keyboard::{map_key_to_enigo, KeyboardInputPayload};
use domus_remotedesk_lib::input::mouse::{calculate_pixel_coords, parse_button, MouseInputPayload};
use domus_remotedesk_lib::ipc::commands::{get_system_status, AppState};
use domus_remotedesk_lib::ipc::events::{FramePayload, StreamErrorPayload, StreamStatusPayload};
use enigo::{Button, Key};
use std::sync::atomic::Ordering;

// ============================================================================
// 1. SCREEN CAPTURE PIPELINE ADVERSARIAL TESTS
// ============================================================================

#[test]
fn test_display_enumeration_robustness() {
    let monitors_res = list_all_monitors();
    assert!(
        monitors_res.is_ok(),
        "list_all_monitors must not return an error in standard environment"
    );
    let monitors = monitors_res.unwrap();

    // Verify DisplayInfo structure contract
    for (idx, m) in monitors.iter().enumerate() {
        assert!(
            !m.name.is_empty(),
            "Display name must not be empty at index {}",
            idx
        );
        assert!(
            m.scale_factor > 0.0,
            "Scale factor must be positive at index {}",
            idx
        );
    }
}

#[test]
fn test_monitor_geometry_fallback_and_boundaries() {
    // 1. Querying an astronomical non-existent display ID should fall back cleanly or return Err, never panic
    let fallback_res = get_monitor_geometry(999_999);
    // If monitors are present, it falls back to first/primary monitor geometry; if no monitors, returns Err
    if let Ok((x, y, w, h)) = fallback_res {
        assert!(w > 0, "Fallback monitor width must be > 0");
        assert!(h > 0, "Fallback monitor height must be > 0");
        println!("Fallback geometry returned: ({}, {}, {}, {})", x, y, w, h);
    }

    // 2. Querying display_id = 0
    let res_zero = get_monitor_geometry(0);
    assert!(
        res_zero.is_ok() || res_zero.is_err(),
        "Must return Result without panic"
    );
}

#[test]
fn test_jpeg_buffer_recycling_zero_heap_churn() {
    let mut encoder = FrameEncoder::new(75);
    let initial_cap = encoder.buffer_capacity();
    let initial_scratch = encoder.scratch_capacity();

    assert!(
        initial_cap >= 256 * 1024,
        "Initial buffer capacity must be at least 256KB"
    );
    assert!(
        initial_scratch >= 1920 * 1080 * 3,
        "Initial scratch capacity must cover 1080p RGB"
    );

    let width = 640;
    let height = 480;
    let frame_len = (width * height * 4) as usize;
    let mut frame_data = vec![0u8; frame_len];

    // Prime the encoder with first frame
    let _ = encoder
        .encode_rgba(width, height, &frame_data)
        .expect("First frame encode");
    let capacity_after_first = encoder.buffer_capacity();
    let scratch_after_first = encoder.scratch_capacity();

    // Stress test: 100 consecutive frames with alternating color patterns
    for i in 0..100 {
        let r = ((i * 17) % 256) as u8;
        let g = ((i * 31) % 256) as u8;
        let b = ((i * 59) % 256) as u8;

        for chunk in frame_data.as_chunks_mut::<4>().0 {
            chunk[0] = r;
            chunk[1] = g;
            chunk[2] = b;
            chunk[3] = 255;
        }

        let encoded = encoder
            .encode_rgba(width, height, &frame_data)
            .expect("Consecutive frame encode");
        // Verify valid JPEG SOI marker
        assert_eq!(encoded[0], 0xFF);
        assert_eq!(encoded[1], 0xD8);

        // BUFFER RECYCLING PROOF: Capacities MUST NOT grow after priming
        assert_eq!(
            encoder.buffer_capacity(),
            capacity_after_first,
            "JPEG buffer reallocated at frame {}! Expected zero heap churn.",
            i
        );
        assert_eq!(
            encoder.scratch_capacity(),
            scratch_after_first,
            "RGB scratch buffer reallocated at frame {}! Expected zero heap churn.",
            i
        );
    }
}

#[test]
fn test_encoder_adversarial_inputs() {
    let mut encoder = FrameEncoder::new(80);

    // 1. Zero dimensions
    assert!(encoder.encode_rgba(0, 100, &[]).is_err());
    assert!(encoder.encode_rgba(100, 0, &[]).is_err());
    assert!(encoder.encode_rgba(0, 0, &[]).is_err());

    // 2. Buffer too small for declared dimensions
    let small_buffer = vec![0u8; 10];
    let err = encoder.encode_rgba(100, 100, &small_buffer).unwrap_err();
    assert!(
        err.contains("insuficiente"),
        "Expected insufficient buffer error, got: {}",
        err
    );

    // 3. Overflow protection in pixel calculation (u32::MAX)
    let overflow_err = encoder.encode_rgba(u32::MAX, u32::MAX, &[]).unwrap_err();
    assert!(
        overflow_err.contains("Overflow"),
        "Expected overflow error, got: {}",
        overflow_err
    );

    // 4. Quality clamping
    encoder.set_quality(0);
    assert_eq!(encoder.quality(), 1);
    encoder.set_quality(255);
    assert_eq!(encoder.quality(), 100);

    // 5. Minimal 1x1 pixel frame
    let pixel_rgba = [255, 128, 64, 255];
    let b64 = encoder
        .encode_to_base64(1, 1, &pixel_rgba)
        .expect("1x1 encode");
    assert!(
        !b64.is_empty(),
        "Base64 string must not be empty for 1x1 frame"
    );
}

#[test]
fn test_capture_manager_lifecycle_stress() {
    let manager = CaptureManager::new();
    assert!(!manager.is_running());

    // Multiple redundant stops must be safe
    assert!(manager.stop().is_ok());
    assert!(manager.stop().is_ok());
    assert!(!manager.is_running());

    // CaptureConfig defaults and bounds
    let default_cfg = CaptureConfig::default();
    assert_eq!(default_cfg.fps, 30);
    assert_eq!(default_cfg.quality, 75);
    assert_eq!(default_cfg.display_id, 0);
}

// ============================================================================
// 2. INPUT INJECTION PIPELINE ADVERSARIAL TESTS
// ============================================================================

#[test]
fn test_coordinate_transformation_extreme_coords() {
    let mon_x = 100;
    let mon_y = 200;
    let width = 1920;
    let height = 1080;

    // Normal boundaries
    assert_eq!(
        calculate_pixel_coords(0.0, 0.0, mon_x, mon_y, width, height),
        (100, 200)
    );
    assert_eq!(
        calculate_pixel_coords(0.5, 0.5, mon_x, mon_y, width, height),
        (100 + 960, 200 + 540)
    );
    assert_eq!(
        calculate_pixel_coords(1.0, 1.0, mon_x, mon_y, width, height),
        (100 + 1920, 200 + 1080)
    );

    // Adversarial extremes required by mission: -10.0 and 100.0
    assert_eq!(
        calculate_pixel_coords(-10.0, 100.0, mon_x, mon_y, width, height),
        (100, 200 + 1080),
        "Extreme -10.0 and 100.0 must be clamped to [0.0, 1.0]"
    );

    assert_eq!(
        calculate_pixel_coords(100.0, -10.0, mon_x, mon_y, width, height),
        (100 + 1920, 200),
        "Extreme 100.0 and -10.0 must be clamped to [0.0, 1.0]"
    );

    // Hyper-extremes
    assert_eq!(
        calculate_pixel_coords(-99999.0, 99999.0, 0, 0, width, height),
        (0, 1080)
    );
    assert_eq!(
        calculate_pixel_coords(f64::NEG_INFINITY, f64::INFINITY, 0, 0, width, height),
        (0, 1080)
    );

    // Floating point NaN should not panic
    let (nan_x, nan_y) = calculate_pixel_coords(f64::NAN, f64::NAN, 0, 0, width, height);
    println!("NaN coordinate evaluation: ({}, {})", nan_x, nan_y);
}

#[test]
fn test_mouse_button_parsing_adversarial() {
    // Valid casings
    assert_eq!(parse_button(Some("left")), Button::Left);
    assert_eq!(parse_button(Some("LEFT")), Button::Left);
    assert_eq!(parse_button(Some("Left")), Button::Left);
    assert_eq!(parse_button(Some("right")), Button::Right);
    assert_eq!(parse_button(Some("RIGHT")), Button::Right);
    assert_eq!(parse_button(Some("Right")), Button::Right);
    assert_eq!(parse_button(Some("middle")), Button::Middle);
    assert_eq!(parse_button(Some("MIDDLE")), Button::Middle);
    assert_eq!(parse_button(Some("Middle")), Button::Middle);

    // None defaults to Left
    assert_eq!(parse_button(None), Button::Left);

    // Unknown strings default safely to Left without panic
    assert_eq!(parse_button(Some("unknown")), Button::Left);
    assert_eq!(parse_button(Some("")), Button::Left);
    assert_eq!(parse_button(Some("button4")), Button::Left);
}

#[test]
fn test_mouse_payload_deserialization_matrix() {
    let actions = ["move", "down", "up", "click", "double_click", "scroll"];
    for act in actions {
        let json = format!(
            r#"{{"kind":"{}","x_norm":0.25,"y_norm":0.75,"button":"right","delta_x":10.0,"delta_y":-20.0}}"#,
            act
        );
        let payload: MouseInputPayload = serde_json::from_str(&json).expect("Deserialization");
        assert_eq!(payload.kind, act);
        assert_eq!(payload.x_norm, 0.25);
        assert_eq!(payload.y_norm, 0.75);
        assert_eq!(payload.button.as_deref(), Some("right"));
        assert_eq!(payload.delta_x, Some(10.0));
        assert_eq!(payload.delta_y, Some(-20.0));
    }
}

#[test]
fn test_keyboard_abnt2_and_unicode_mapping() {
    // Brazilian Portuguese characters (ABNT2 layout)
    let brazilian_chars = [
        ("ç", Key::Unicode('ç')),
        ("Ç", Key::Unicode('Ç')),
        ("ã", Key::Unicode('ã')),
        ("Ã", Key::Unicode('Ã')),
        ("é", Key::Unicode('é')),
        ("É", Key::Unicode('É')),
        ("ê", Key::Unicode('ê')),
        ("Ê", Key::Unicode('Ê')),
        ("õ", Key::Unicode('õ')),
        ("Õ", Key::Unicode('Õ')),
        ("à", Key::Unicode('à')),
        ("À", Key::Unicode('À')),
        ("ü", Key::Unicode('ü')),
        ("í", Key::Unicode('í')),
        ("ó", Key::Unicode('ó')),
    ];

    for (input, expected) in brazilian_chars {
        assert_eq!(
            map_key_to_enigo(input, None),
            Some(expected),
            "Failed mapping Brazilian unicode character: '{}'",
            input
        );
    }
}

#[test]
fn test_keyboard_special_keys_and_modifiers() {
    let special_keys = [
        ("Enter", Key::Return),
        ("return", Key::Return),
        ("Backspace", Key::Backspace),
        ("Tab", Key::Tab),
        ("Escape", Key::Escape),
        ("esc", Key::Escape),
        ("space", Key::Space),
        ("ArrowUp", Key::UpArrow),
        ("up", Key::UpArrow),
        ("ArrowDown", Key::DownArrow),
        ("down", Key::DownArrow),
        ("ArrowLeft", Key::LeftArrow),
        ("left", Key::LeftArrow),
        ("ArrowRight", Key::RightArrow),
        ("right", Key::RightArrow),
        ("Delete", Key::Delete),
        ("del", Key::Delete),
        ("Home", Key::Home),
        ("End", Key::End),
        ("PageUp", Key::PageUp),
        ("PageDown", Key::PageDown),
        ("CapsLock", Key::CapsLock),
        ("Control", Key::Control),
        ("ctrl", Key::Control),
        ("Alt", Key::Alt),
        ("Shift", Key::Shift),
        ("Meta", Key::Meta),
        ("win", Key::Meta),
        ("F1", Key::F1),
        ("F5", Key::F5),
        ("F12", Key::F12),
    ];

    for (name, expected) in special_keys {
        assert_eq!(
            map_key_to_enigo(name, None),
            Some(expected),
            "Failed mapping special key: '{}'",
            name
        );
    }

    // Whitespace resilience for named keys
    assert_eq!(map_key_to_enigo("  Enter  ", None), Some(Key::Return));

    // Fallback on KeyboardEvent.code
    assert_eq!(
        map_key_to_enigo("Unidentified", Some("Enter")),
        Some(Key::Return)
    );
    assert_eq!(
        map_key_to_enigo("Unidentified", Some("NumpadEnter")),
        Some(Key::Return)
    );
    assert_eq!(
        map_key_to_enigo("Unidentified", Some("Space")),
        Some(Key::Space)
    );
    assert_eq!(
        map_key_to_enigo("Unidentified", Some("ArrowRight")),
        Some(Key::RightArrow)
    );
}

/// EMPIRICAL BUG REPRODUCTION:
/// DOM KeyboardEvent produces `key: " "` when the spacebar is pressed.
/// In `src/input/keyboard.rs`, line 30 contains: `" " | "space" => Some(Key::Space),`
/// However, line 23 performs `let key_clean = key_str.trim();` unconditionally before matching.
/// Since `" ".trim()` evaluates to `""`, the pattern `" "` can never be reached,
/// and `map_key_to_enigo(" ", None)` returns `None`!
#[test]
fn test_reproduce_spacebar_trim_dead_code_bug() {
    let res_space_none = map_key_to_enigo(" ", None);
    println!(
        "Empirical verification of map_key_to_enigo(\" \", None): {:?}",
        res_space_none
    );
    assert_eq!(
        res_space_none,
        Some(Key::Space),
        "Spacebar keystroke (' ') without code must map cleanly to Some(Key::Space)."
    );

    let res_space_code = map_key_to_enigo(" ", Some("Space"));
    println!(
        "Empirical verification of map_key_to_enigo(\" \", Some(\"Space\")): {:?}",
        res_space_code
    );
    assert_eq!(
        res_space_code,
        Some(Key::Space),
        "Spacebar keystroke (' ') with code 'Space' must map cleanly to Some(Key::Space)."
    );

    let res_word_none = map_key_to_enigo("space", None);
    println!(
        "Empirical verification of map_key_to_enigo(\"space\", None): {:?}",
        res_word_none
    );
    assert_eq!(
        res_word_none,
        Some(Key::Space),
        "Spacebar keystroke ('space') without code must map cleanly to Some(Key::Space)."
    );
}

#[test]
fn test_keyboard_payload_deserialization_matrix() {
    let json = r#"{
        "kind": "type",
        "text": "Configuração de Rede: 192.168.1.1 — Acesso Concedido!",
        "ctrl": true,
        "alt": false,
        "shift": true,
        "meta": false
    }"#;

    let payload: KeyboardInputPayload = serde_json::from_str(json).expect("Deserialization");
    assert_eq!(payload.kind, "type");
    assert_eq!(
        payload.text.as_deref(),
        Some("Configuração de Rede: 192.168.1.1 — Acesso Concedido!")
    );
    assert!(payload.ctrl);
    assert!(!payload.alt);
    assert!(payload.shift);
    assert!(!payload.meta);
}

// ============================================================================
// 3. TAURI IPC ROUTER & PAYLOAD VERIFICATION
// ============================================================================

#[test]
fn test_ipc_system_status_and_app_state() {
    let status = get_system_status().expect("get_system_status");
    assert_eq!(status, "Domus RemoteDesk Rust Core: Online");

    let state = AppState::new().expect("AppState::new");
    assert_eq!(state.active_display_id.load(Ordering::SeqCst), 0);
    assert!(!state.capture.is_running());

    // Update display ID
    state.active_display_id.store(2, Ordering::SeqCst);
    assert_eq!(state.active_display_id.load(Ordering::SeqCst), 2);
}

#[test]
fn test_ipc_event_payloads_serialization_schema() {
    // 1. stream:frame payload
    let frame = FramePayload {
        display_id: 2,
        width: 2560,
        height: 1440,
        format: "jpeg".into(),
        data: "/9j/4AAQSkZJRgABAQEASABIAAD...".into(),
        timestamp: 1731272400000,
    };
    let frame_json = serde_json::to_string(&frame).expect("serialize FramePayload");
    assert!(frame_json.contains("\"display_id\":2"));
    assert!(frame_json.contains("\"width\":2560"));
    assert!(frame_json.contains("\"height\":1440"));
    assert!(frame_json.contains("\"format\":\"jpeg\""));
    assert!(frame_json.contains("\"data\":\"/9j/4AAQSkZJRgABAQEASABIAAD...\""));
    assert!(frame_json.contains("\"timestamp\":1731272400000"));

    // 2. stream:status payload
    let status_reconnecting = StreamStatusPayload {
        state: "reconnecting".into(),
        message: Some("Superfície DXGI perdida, reconectando...".into()),
    };
    let reconn_json =
        serde_json::to_string(&status_reconnecting).expect("serialize StreamStatusPayload");
    assert!(reconn_json.contains("\"state\":\"reconnecting\""));
    assert!(reconn_json.contains("\"message\":\"Superfície DXGI perdida, reconectando...\""));

    // 3. stream:error payload
    let error_payload = StreamErrorPayload {
        code: "DXGI_ACCESS_LOST".into(),
        message: "Desktop duplication access lost".into(),
    };
    let err_json = serde_json::to_string(&error_payload).expect("serialize StreamErrorPayload");
    assert!(err_json.contains("\"code\":\"DXGI_ACCESS_LOST\""));
    assert!(err_json.contains("\"message\":\"Desktop duplication access lost\""));
}
