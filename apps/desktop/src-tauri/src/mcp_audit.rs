use rand_core::{OsRng, RngCore};
use serde::Serialize;
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

const MAX_AUDIT_ENTRIES: usize = 200;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AuditOutcome {
    Succeeded,
    Denied,
    Failed,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEntry {
    pub correlation_id: String,
    pub timestamp_ms: u64,
    pub tool: String,
    pub outcome: AuditOutcome,
    pub app_version: String,
    pub identity: String,
    pub summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intent: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub factual: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub monitor_id: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
}

#[derive(Default)]
pub struct AuditLog {
    entries: Mutex<VecDeque<AuditEntry>>,
    pub(crate) diagnostics: Arc<crate::mcp_diagnostics::Diagnostics>,
}

pub fn new_correlation_id() -> String {
    let mut bytes = [0u8; 12];
    OsRng.fill_bytes(&mut bytes);
    let mut out = String::with_capacity(28);
    out.push_str("mcp-");
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn sanitize_summary(raw: &str) -> String {
    let clean: String = raw
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(240)
        .collect();
    clean.trim().to_owned()
}

impl AuditLog {
    pub fn with_diagnostics(diagnostics: Arc<crate::mcp_diagnostics::Diagnostics>) -> Self {
        Self { diagnostics, ..Self::default() }
    }

    pub fn record(
        &self,
        correlation_id: &str,
        tool: &str,
        outcome: AuditOutcome,
        identity: &str,
        summary: &str,
    ) {
        self.record_detailed(correlation_id, tool, outcome, identity, summary, None, None, None, None);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_detailed(
        &self,
        correlation_id: &str,
        tool: &str,
        outcome: AuditOutcome,
        identity: &str,
        summary: &str,
        intent: Option<&str>,
        factual: Option<&str>,
        monitor_id: Option<u32>,
        duration_ms: Option<u64>,
    ) {
        let entry = AuditEntry {
            correlation_id: correlation_id.to_owned(),
            timestamp_ms: now_ms(),
            tool: tool.to_owned(),
            outcome,
            app_version: env!("CARGO_PKG_VERSION").to_owned(),
            identity: sanitize_summary(identity),
            summary: sanitize_summary(summary),
            intent: intent.map(sanitize_summary),
            factual: factual.map(sanitize_summary),
            monitor_id,
            duration_ms,
        };
        if let Ok(mut guard) = self.entries.lock() {
            if guard.len() >= MAX_AUDIT_ENTRIES {
                guard.pop_front();
            }
            guard.push_back(entry);
        }
    }

    pub fn list(&self) -> Vec<AuditEntry> {
        self.entries
            .lock()
            .map(|guard| guard.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.entries.lock() {
            guard.clear();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounds_entries_and_sanitizes_control_chars() {
        let log = AuditLog::default();
        for i in 0..210 {
            log.record(
                &new_correlation_id(),
                "remotedesk_status",
                AuditOutcome::Succeeded,
                "oauth:owner",
                &format!("call #{i}\nline"),
            );
        }
        let items = log.list();
        assert_eq!(items.len(), MAX_AUDIT_ENTRIES);
        assert!(!items.last().unwrap().summary.contains('\n'));
    }
}
