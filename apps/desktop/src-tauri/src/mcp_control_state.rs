use crate::{
    mcp_aura_overlay::AuraOverlayHandle,
    native_lease::MonitorStamp,
};
use serde::{Deserialize, Serialize};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ControlState {
    #[default]
    Idle,
    Connected,
    Active,
    Paused,
    AwaitingConfirmation,
    Stopping,
    Terminated,
    Error,
}

impl ControlState {
    pub fn can_transition_to(self, next: Self) -> bool {
        if self == next {
            return true;
        }
        match self {
            Self::Idle => matches!(next, Self::Connected | Self::Active | Self::Terminated | Self::Error),
            Self::Connected => matches!(
                next,
                Self::Idle | Self::Active | Self::Paused | Self::AwaitingConfirmation | Self::Stopping | Self::Terminated | Self::Error
            ),
            Self::Active => matches!(
                next,
                Self::Idle | Self::Connected | Self::Paused | Self::AwaitingConfirmation | Self::Stopping | Self::Terminated | Self::Error
            ),
            Self::Paused => matches!(
                next,
                Self::Active | Self::Connected | Self::AwaitingConfirmation | Self::Stopping | Self::Terminated | Self::Error
            ),
            Self::AwaitingConfirmation => matches!(
                next,
                Self::Active | Self::Paused | Self::Connected | Self::Stopping | Self::Terminated | Self::Error
            ),
            Self::Stopping => matches!(next, Self::Terminated | Self::Idle | Self::Error),
            Self::Terminated => matches!(next, Self::Idle | Self::Connected),
            Self::Error => matches!(next, Self::Idle | Self::Connected | Self::Terminated),
        }
    }

    pub fn transition(self, next: Self) -> Result<Self, String> {
        if self.can_transition_to(next) {
            Ok(next)
        } else {
            Err(format!("Transição de estado inválida: {self:?} -> {next:?}"))
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PauseOrigin {
    #[default]
    None,
    AgentPaused,
    UserPaused,
    HumanPriorityPaused,
    SecurityPaused,
    SessionRevoked,
    SessionTerminated,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum OperationLifecycle {
    Received,
    Validating,
    AwaitingConfirmation,
    Executing,
    Succeeded,
    Failed,
    Cancelled,
    Paused,
    Denied,
}

fn default_priority_policy() -> String {
    "human_priority".to_owned()
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuraSettings {
    pub enabled: bool,
    pub color_hex: String,
    pub thickness_px: u32,
    pub opacity: f32,
    pub animation: bool,
    pub show_control_bar: bool,
    pub bar_position: String,
    pub cursor_indicator: bool,
    #[serde(default)]
    pub show_in_recordings: bool,
    pub human_priority_mode: bool,
    #[serde(default = "default_priority_policy")]
    pub priority_policy: String,
    #[serde(default)]
    pub excluded_monitors: Vec<u32>,
}

impl Default for AuraSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            color_hex: "#38BDF8".to_owned(),
            thickness_px: 6,
            opacity: 0.85,
            animation: true,
            show_control_bar: true,
            bar_position: "top-center".to_owned(),
            cursor_indicator: true,
            show_in_recordings: false,
            human_priority_mode: true,
            priority_policy: default_priority_policy(),
            excluded_monitors: Vec::new(),
        }
    }
}

impl AuraSettings {
    pub fn sanitized(mut self) -> Self {
        self.thickness_px = self.thickness_px.clamp(2, 16);
        self.opacity = if self.opacity.is_finite() {
            self.opacity.clamp(0.2, 1.0)
        } else {
            0.85
        };
        let valid_hex = self.color_hex.starts_with('#')
            && self.color_hex.len() == 7
            && self.color_hex[1..].bytes().all(|b| b.is_ascii_hexdigit());
        if !valid_hex {
            self.color_hex = "#38BDF8".to_owned();
        }
        if !matches!(
            self.bar_position.as_str(),
            "top-center" | "top-right" | "bottom-center" | "bottom-right"
        ) {
            self.bar_position = "top-center".to_owned();
        }
        if !matches!(
            self.priority_policy.as_str(),
            "human_priority" | "shared" | "exclusive_temp"
        ) {
            self.priority_policy = default_priority_policy();
        }
        self.human_priority_mode = self.priority_policy == "human_priority";
        self
    }

    pub fn active_rgb(&self) -> (u8, u8, u8) {
        let hex = self.color_hex.trim_start_matches('#');
        if hex.len() == 6 {
            if let (Ok(r), Ok(g), Ok(b)) = (
                u8::from_str_radix(&hex[0..2], 16),
                u8::from_str_radix(&hex[2..4], 16),
                u8::from_str_radix(&hex[4..6], 16),
            ) {
                return (r, g, b);
            }
        }
        (56, 189, 248)
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationDisplay {
    pub operation_id: String,
    pub tool: String,
    pub intent: String,
    pub factual: String,
    pub lifecycle: OperationLifecycle,
    pub outcome_message: Option<String>,
    pub started_at_ms: u64,
    pub finished_at_ms: Option<u64>,
    pub visible_until_ms: u64,
    pub monitor_id: Option<u32>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControlBarSnapshot {
    pub state: ControlState,
    pub agent_name: String,
    pub current_operation: Option<OperationDisplay>,
    pub last_operation: Option<OperationDisplay>,
    pub remaining_seconds: u64,
    pub infinite: bool,
    pub pending_confirmation: bool,
    pub human_priority_paused: bool,
    pub visual_monitors: Vec<u32>,
    pub settings: AuraSettings,
}

pub fn epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub async fn wait_for_deadline(mut rx: tokio::sync::watch::Receiver<Option<Instant>>) {
    loop {
        let deadline = *rx.borrow_and_update();
        match deadline {
            Some(exp) => tokio::select! {
                _ = tokio::time::sleep_until(exp.into()) => break,
                res = rx.changed() => if res.is_err() { break; },
            },
            None => if rx.changed().await.is_err() { break; },
        }
    }
}

#[derive(Default)]
pub struct ControlRuntime {
    pub state: ControlState,
    pub pause_origin: PauseOrigin,
    pub pause_reason: Option<String>,
    pub current_operation: Option<OperationDisplay>,
    pub last_operation: Option<OperationDisplay>,
    pub pending_confirmation: bool,
    pub human_priority_paused: bool,
    pub settings: AuraSettings,
    pub agent_input_grace_until: Option<Instant>,
    pub last_agent_activity_at: Option<Instant>,
    pub cached_monitors: std::collections::HashMap<u32, MonitorStamp>,
    pub overlay: Option<AuraOverlayHandle>,
}

impl ControlRuntime {
    pub fn active_visible_operation(&self) -> Option<&OperationDisplay> {
        let now = epoch_ms();
        self.current_operation
            .as_ref()
            .filter(|op| op.finished_at_ms.is_none() || now <= op.visible_until_ms)
    }

    pub fn sync_overlay(&self, visual_active: bool, monitors: Vec<MonitorStamp>) {
        let Some(overlay) = &self.overlay else { return; };
        let visible_op = self.active_visible_operation();
        let effective_state = if self.pending_confirmation {
            ControlState::AwaitingConfirmation
        } else if self.state == ControlState::Terminated {
            ControlState::Terminated
        } else if !visual_active && self.state != ControlState::Paused {
            if visible_op.is_some_and(|op| matches!(op.lifecycle, OperationLifecycle::Failed | OperationLifecycle::Denied)) {
                ControlState::Error
            } else {
                ControlState::Idle
            }
        } else {
            self.state
        };
        overlay.update(
            effective_state,
            monitors,
            self.settings.clone(),
            visible_op.map(|o| {
                let status_note = o.outcome_message.as_deref().unwrap_or(&o.factual);
                (o.intent.clone(), status_note.to_owned())
            }),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recording_is_opt_in_for_saved_aura_settings() {
        let mut saved = serde_json::to_value(AuraSettings::default()).unwrap();
        saved.as_object_mut().unwrap().remove("showInRecordings");
        let legacy: AuraSettings = serde_json::from_value(saved.clone()).unwrap();
        assert!(!legacy.show_in_recordings);
        saved["showInRecordings"] = true.into();
        let opted_in: AuraSettings = serde_json::from_value(saved).unwrap();
        assert!(opted_in.sanitized().show_in_recordings);
    }

    #[test]
    fn state_machine_validates_transitions_and_sanitizes_settings() {
        assert_eq!(
            ControlState::Idle.transition(ControlState::Active).unwrap(),
            ControlState::Active
        );
        assert_eq!(
            ControlState::Active.transition(ControlState::Paused).unwrap(),
            ControlState::Paused
        );
        assert_eq!(
            ControlState::Paused.transition(ControlState::Terminated).unwrap(),
            ControlState::Terminated
        );
        assert!(ControlState::Terminated.transition(ControlState::Active).is_err());

        let sanitized = AuraSettings {
            color_hex: "bad".into(),
            thickness_px: 99,
            opacity: 5.0,
            bar_position: "invalid".into(),
            ..Default::default()
        }
        .sanitized();
        assert_eq!(sanitized.color_hex, "#38BDF8");
        assert_eq!(sanitized.thickness_px, 16);
        assert_eq!(sanitized.opacity, 1.0);
        assert_eq!(sanitized.bar_position, "top-center");
    }
}
