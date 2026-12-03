use crate::{
    mcp_agent_session::{random_token_id, AgentSessionManager},
    mcp_aura_overlay::AuraOverlayHandle,
    mcp_control_state::{
        epoch_ms, AuraSettings, ControlBarSnapshot, ControlState, OperationDisplay,
        OperationLifecycle, PauseOrigin,
    },
    native_lease::MonitorStamp,
    native_monitor::exact_monitor,
};
use std::time::{Duration, Instant};

impl AgentSessionManager {
    pub fn attach_overlay(&self, overlay: AuraOverlayHandle) {
        if let Ok(mut ctrl) = self.control.lock() {
            ctrl.overlay = Some(overlay);
        }
        self.sync_overlay();
    }

    pub fn settings(&self) -> AuraSettings {
        self.control
            .lock()
            .map(|c| c.settings.clone())
            .unwrap_or_default()
    }

    pub fn update_aura_settings(&self, settings: AuraSettings) -> ControlBarSnapshot {
        let clean = settings.sanitized();
        if let Ok(mut ctrl) = self.control.lock() {
            ctrl.settings = clean;
        }
        self.sync_overlay();
        self.control_bar_snapshot()
    }

    pub fn is_visual_active(&self) -> bool {
        self.snapshot().is_some_and(|s| {
            s.active
                && !s.control_paused
                && (s.permissions.screen_view || s.permissions.input_control)
                && !s.approved_monitors.is_empty()
        })
    }

    pub fn is_control_paused(&self) -> bool {
        self.snapshot().is_some_and(|s| s.control_paused)
    }

    fn approved_monitor_stamps(&self) -> Vec<MonitorStamp> {
        let Some(snap) = self.snapshot() else { return Vec::new(); };
        let mut out = Vec::with_capacity(snap.approved_monitors.len());
        for id in snap.approved_monitors {
            let cached = self.control.lock().ok().and_then(|c| c.cached_monitors.get(&id).cloned());
            if let Some(st) = cached {
                out.push(st);
            } else if let Ok((_, st)) = exact_monitor(id) {
                if let Ok(mut c) = self.control.lock() {
                    c.cached_monitors.insert(id, st.clone());
                }
                out.push(st);
            }
        }
        out
    }

    pub fn has_recent_agent_activity(&self) -> bool {
        self.control.lock().ok().is_some_and(|c| {
            c.current_operation.is_some()
                || c.last_agent_activity_at.is_some_and(|t| t.elapsed() < Duration::from_secs(3))
        })
    }

    pub fn sync_overlay(&self) {
        let visual = self.is_visual_active();
        let monitors = if visual || self.is_control_paused() {
            self.approved_monitor_stamps()
        } else {
            Vec::new()
        };
        if let Ok(ctrl) = self.control.lock() {
            ctrl.sync_overlay(visual, monitors);
        }
    }

    pub fn begin_operation(
        &self,
        tool: &str,
        intent: &str,
        factual: &str,
        monitor_id: Option<u32>,
    ) {
        let visual = self.is_visual_active();
        if let Ok(mut ctrl) = self.control.lock() {
            if visual {
                let _ = ctrl.state.transition(ControlState::Active);
                ctrl.state = ControlState::Active;
            }
            ctrl.human_priority_paused = false;
            ctrl.last_agent_activity_at = Some(Instant::now());
            let now = epoch_ms();
            let op = OperationDisplay {
                operation_id: random_token_id("op_"),
                tool: tool.to_owned(),
                intent: intent.to_owned(),
                factual: factual.to_owned(),
                lifecycle: OperationLifecycle::Executing,
                outcome_message: None,
                started_at_ms: now,
                finished_at_ms: None,
                visible_until_ms: now.saturating_add(30_000),
                monitor_id,
            };
            ctrl.last_operation = Some(op.clone());
            ctrl.current_operation = Some(op);
        }
        self.sync_overlay();
    }

    pub fn end_operation(&self, lifecycle: OperationLifecycle, outcome_message: Option<String>) {
        let visual = self.is_visual_active();
        if let Ok(mut ctrl) = self.control.lock() {
            ctrl.last_agent_activity_at = Some(Instant::now());
            let now = epoch_ms();
            if let Some(op) = ctrl.current_operation.as_mut() {
                op.lifecycle = lifecycle;
                op.outcome_message = outcome_message.clone();
                op.finished_at_ms = Some(now);
                op.visible_until_ms = now.saturating_add(4_500);
                ctrl.last_operation = Some(op.clone());
            }
            if ctrl.state == ControlState::Active && !visual {
                ctrl.state = ControlState::Connected;
            }
        }
        self.sync_overlay();
    }

    pub fn set_awaiting_confirmation(&self, awaiting: bool) {
        if let Ok(mut ctrl) = self.control.lock() {
            ctrl.pending_confirmation = awaiting;
        }
        self.sync_overlay();
    }

    pub fn mark_agent_input(&self) {
        if let Ok(mut ctrl) = self.control.lock() {
            ctrl.agent_input_grace_until = Some(Instant::now() + Duration::from_millis(400));
        }
    }

    pub fn within_agent_input_grace(&self, now: Instant) -> bool {
        self.control
            .lock()
            .ok()
            .and_then(|c| c.agent_input_grace_until)
            .is_some_and(|until| now <= until)
    }

    pub fn pulse_cursor(&self, monitor_id: u32, x: i32, y: i32, kind: &str) {
        if let Ok(ctrl) = self.control.lock() {
            if let Some(overlay) = &ctrl.overlay {
                overlay.pulse_cursor(monitor_id, x, y, kind);
            }
        }
    }

    pub fn toggle_pause_by_hotkey(&self) {
        if self.is_control_paused() {
            let _ = self.resume_control();
        } else {
            let _ = self.pause_control();
        }
    }

    pub fn pause_by_human_priority(&self) {
        if let Ok(mut ctrl) = self.control.lock() {
            ctrl.human_priority_paused = true;
            ctrl.pause_origin = PauseOrigin::HumanPriorityPaused;
            ctrl.pause_reason = Some("Interação física detectada (Human Priority Mode)".to_owned());
            ctrl.state = ControlState::Paused;
        }
        let _ = self.pause_control();
    }

    pub fn emergency_terminate(&self, reason: &str) {
        if let Ok(mut ctrl) = self.control.lock() {
            ctrl.state = ControlState::Terminated;
            ctrl.pause_origin = PauseOrigin::SessionTerminated;
            ctrl.pause_reason = Some(reason.to_owned());
            ctrl.current_operation = None;
            ctrl.pending_confirmation = false;
        }
        self.revoke();
        self.sync_overlay();
    }

    pub fn agent_pause_control(&self, intent: &str) -> Result<serde_json::Value, String> {
        if let Ok(mut ctrl) = self.control.lock() {
            ctrl.pause_origin = PauseOrigin::AgentPaused;
            ctrl.pause_reason = Some(intent.to_owned());
        }
        self.pause_control()?;
        Ok(self.agent_control_state_json())
    }

    pub fn agent_resume_control(&self) -> Result<serde_json::Value, String> {
        let snap = self.snapshot().ok_or_else(|| "Nenhuma sessão de agente ativa.".to_owned())?;
        if snap.revoked || !snap.active {
            return Err("Sessão encerrada ou revogada; nova autorização local necessária.".to_owned());
        }
        let origin = self.control.lock().map(|c| c.pause_origin).unwrap_or(PauseOrigin::None);
        if snap.control_paused && origin != PauseOrigin::AgentPaused {
            return Err(format!(
                "Retomada recusada: pausa originada por {origin:?} exige aprovação local no DOMUS."
            ));
        }
        if snap.control_paused {
            self.resume_control()?;
        }
        Ok(self.agent_control_state_json())
    }

    pub fn agent_control_state_json(&self) -> serde_json::Value {
        let snap = self.snapshot();
        let ctrl = self.control.lock();
        let (origin, reason, has_pending) = match &ctrl {
            Ok(c) => (c.pause_origin, c.pause_reason.clone(), c.current_operation.as_ref().is_some_and(|o| o.finished_at_ms.is_none())),
            Err(_) => (PauseOrigin::None, None, false),
        };
        let session_valid = snap.as_ref().is_some_and(|s| s.active && !s.revoked);
        let paused = snap.as_ref().is_some_and(|s| s.control_paused);
        let effective_origin = if snap.as_ref().is_some_and(|s| s.revoked) {
            PauseOrigin::SessionRevoked
        } else {
            origin
        };
        let can_resume_by_agent = session_valid && (!paused || effective_origin == PauseOrigin::AgentPaused);
        serde_json::json!({
            "state": if !session_valid { "TERMINATED" } else if paused { "PAUSED" } else if self.is_visual_active() { "ACTIVE" } else { "CONNECTED" },
            "pausedBy": effective_origin,
            "reason": reason,
            "canResumeByAgent": can_resume_by_agent,
            "requiresLocalApproval": paused && !can_resume_by_agent,
            "sessionValid": session_valid,
            "controlPaused": paused,
            "hasPendingOperation": has_pending
        })
    }

    pub fn control_bar_snapshot(&self) -> ControlBarSnapshot {
        let snap = self.snapshot();
        let visual = self.is_visual_active();
        let ctrl = self.control.lock();
        let (state, current_operation, last_operation, pending_confirmation, human_priority_paused, settings) =
            match ctrl {
                Ok(c) => {
                    let st = if snap.as_ref().is_some_and(|s| s.revoked) {
                        ControlState::Terminated
                    } else if c.pending_confirmation {
                        ControlState::AwaitingConfirmation
                    } else if snap.as_ref().is_some_and(|s| s.control_paused) {
                        ControlState::Paused
                    } else if visual {
                        ControlState::Active
                    } else if snap.as_ref().is_some_and(|s| s.active) {
                        ControlState::Connected
                    } else {
                        ControlState::Idle
                    };
                    (
                        st,
                        c.active_visible_operation().cloned(),
                        c.last_operation.clone(),
                        c.pending_confirmation,
                        c.human_priority_paused,
                        c.settings.clone(),
                    )
                }
                Err(_) => (ControlState::Error, None, None, false, false, AuraSettings::default()),
            };
        ControlBarSnapshot {
            state,
            agent_name: snap
                .as_ref()
                .and_then(|s| s.client.client_name.clone())
                .unwrap_or_else(|| "Agente MCP".to_owned()),
            current_operation,
            last_operation,
            remaining_seconds: snap.as_ref().map_or(0, |s| s.remaining_seconds),
            infinite: snap.as_ref().is_some_and(|s| s.infinite),
            pending_confirmation,
            human_priority_paused,
            visual_monitors: snap.map_or_else(Vec::new, |s| s.approved_monitors),
            settings,
        }
    }
}
