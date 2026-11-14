use serde::{Deserialize, Serialize};

/// Payload transmitido via evento Tauri `stream:frame`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct FramePayload {
    pub display_id: u32,
    pub width: u32,
    pub height: u32,
    pub format: String,
    pub data: String,
    pub timestamp: u64,
}

/// Payload transmitido via evento Tauri `stream:status`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct StreamStatusPayload {
    pub state: String, // "connected" | "reconnecting" | "ended" | "error"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

/// Payload transmitido via evento Tauri `stream:error`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct StreamErrorPayload {
    pub code: String,
    pub message: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_frame_payload_serialization() {
        let payload = FramePayload {
            display_id: 1,
            width: 1920,
            height: 1080,
            format: "jpeg".into(),
            data: "AQIDBA==".into(),
            timestamp: 1700000000000,
        };

        let json = serde_json::to_string(&payload).expect("serialize FramePayload");
        assert!(json.contains("\"display_id\":1"));
        assert!(json.contains("\"format\":\"jpeg\""));
        assert!(json.contains("\"data\":\"AQIDBA==\""));

        let deserialized: FramePayload =
            serde_json::from_str(&json).expect("deserialize FramePayload");
        assert_eq!(deserialized, payload);
    }

    #[test]
    fn test_stream_status_serialization() {
        let status = StreamStatusPayload {
            state: "connected".into(),
            message: Some("Stream iniciado com sucesso".into()),
        };

        let json = serde_json::to_string(&status).expect("serialize StreamStatusPayload");
        assert!(json.contains("\"state\":\"connected\""));
        assert!(json.contains("\"message\":\"Stream iniciado com sucesso\""));

        let status_none = StreamStatusPayload {
            state: "ended".into(),
            message: None,
        };
        let json_none = serde_json::to_string(&status_none).expect("serialize StreamStatusPayload");
        assert!(!json_none.contains("\"message\""));
    }
}
