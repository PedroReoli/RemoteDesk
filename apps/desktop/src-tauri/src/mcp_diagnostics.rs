use crate::mcp_tool_schemas::all_tools;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashSet, VecDeque},
    fs::{self, File},
    io::Read,
    path::{Path, PathBuf},
    sync::{mpsc, Arc, Mutex, OnceLock},
    time::{SystemTime, UNIX_EPOCH},
};

const MAX_EVENTS: usize = 200;
const MAX_BYTES: u64 = 256 * 1024;
const RETENTION_MS: u64 = 7 * 24 * 60 * 60 * 1000;

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Stage {
    Capture,
    WindowsInput,
    Tool,
}

impl Stage {
    fn of(tool: &str) -> Self {
        match tool {
            "remotedesk_capture_window" | "remotedesk_screenshot" => Self::Capture,
            "remotedesk_click" | "remotedesk_drag" | "remotedesk_scroll" | "remotedesk_type"
            | "remotedesk_press_key" | "remotedesk_press_keys" | "remotedesk_focus_window" => Self::WindowsInput,
            _ => Self::Tool,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Event {
    correlation_id: String,
    timestamp_ms: u64,
    app_version: String,
    tool: String,
    stage: Stage,
    code: String,
    authorization_ms: u64,
    execution_ms: u64,
}

impl Event {
    fn valid(&self, now: u64) -> bool {
        self.timestamp_ms <= now && now - self.timestamp_ms <= RETENTION_MS
            && self.correlation_id.strip_prefix("mcp-").is_some_and(|id| id.len() == 24 && id.bytes().all(|b| b.is_ascii_hexdigit()))
            && self.app_version.len() <= 24 && self.app_version.split('.').count() == 3
            && self.app_version.split('.').all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
            && known_tools().contains(&self.tool)
            && safe_code(&self.code) == self.code
    }
}

#[derive(Default)]
pub struct Diagnostics {
    events: Arc<Mutex<VecDeque<Event>>>,
    writer: Option<mpsc::SyncSender<()>>,
}

impl Diagnostics {
    pub fn for_current_user() -> Self {
        std::env::var_os("LOCALAPPDATA").map(|base| {
            Self::open(PathBuf::from(base).join("Domus RemoteDesk").join("mcp-diagnostics-v1.json"))
        }).unwrap_or_default()
    }

    fn open(path: PathBuf) -> Self {
        let events = Arc::new(Mutex::new(VecDeque::new()));
        let (writer, pending) = mpsc::sync_channel(1);
        let shared = Arc::clone(&events);
        let worker = std::thread::Builder::new().name("domus-mcp-diagnostics".into()).spawn(move || {
            let had_history = path.is_file();
            let mut history = load(&path);
            if let Ok(mut live) = shared.lock() {
                // Commands can already have recorded events while disk history was loading.
                history.append(&mut live);
                history.drain(..history.len().saturating_sub(MAX_EVENTS));
                *live = history;
            }
            if had_history {
                let _ = save(&path, &entries(&shared));
            }
            while pending.recv().is_ok() {
                let snapshot = entries(&shared);
                let _ = save(&path, &snapshot);
            }
        });
        Self { events, writer: worker.ok().map(|_| writer) }
    }

    pub fn record(&self, correlation_id: &str, tool: &str, code: &str, authorization_ms: u64, execution_ms: u64) {
        if !known_tools().contains(tool) {
            return;
        }
        let now = now_ms();
        if let Ok(mut events) = self.events.lock() {
            events.retain(|event| now.saturating_sub(event.timestamp_ms) <= RETENTION_MS);
            if events.len() >= MAX_EVENTS {
                events.pop_front();
            }
            events.push_back(Event {
                correlation_id: correlation_id.to_owned(),
                timestamp_ms: now,
                app_version: env!("CARGO_PKG_VERSION").to_owned(),
                tool: tool.to_owned(),
                stage: Stage::of(tool),
                code: safe_code(code).to_owned(),
                authorization_ms,
                execution_ms,
            });
        }
        if let Some(writer) = &self.writer {
            let _ = writer.try_send(());
        }
    }

    pub fn snapshot(&self) -> Vec<Event> {
        entries(&self.events)
    }
}

fn entries(events: &Mutex<VecDeque<Event>>) -> Vec<Event> {
    let now = now_ms();
    events.lock().map(|events| events.iter().filter(|event| event.valid(now)).cloned().collect()).unwrap_or_default()
}

fn known_tools() -> &'static HashSet<String> {
    static TOOLS: OnceLock<HashSet<String>> = OnceLock::new();
    TOOLS.get_or_init(|| all_tools().into_iter().filter_map(|tool| tool["name"].as_str().map(str::to_owned)).collect())
}

fn safe_code(code: &str) -> &str {
    match code {
        "OK" | "INVALID_INTENT_LENGTH" | "FOCUS_NOT_CONFIRMED" | "HUMAN_INPUT_DETECTED"
        | "MONITOR_NOT_AUTHORIZED" | "KEYBOARD_TARGET_REQUIRED" | "UNSUPPORTED_KEY"
        | "CONTROL_PAUSED" | "IO_CONSENT_EXPIRED" | "WORKSPACE_NOT_SELECTED"
        | "SECURE_DESKTOP_BLOCKED" | "PERMISSION_DENIED" | "OPERATION_FAILED" => code,
        _ => "OPERATION_FAILED",
    }
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64)
}

fn load(path: &Path) -> VecDeque<Event> {
    let mut bytes = Vec::new();
    if File::open(path).and_then(|file| file.take(MAX_BYTES + 1).read_to_end(&mut bytes)).is_err()
        || bytes.len() as u64 > MAX_BYTES
    {
        return VecDeque::new();
    }
    let now = now_ms();
    let mut events = serde_json::from_slice::<Vec<Event>>(&bytes).unwrap_or_default();
    events.retain(|event| event.valid(now));
    let start = events.len().saturating_sub(MAX_EVENTS);
    events.into_iter().skip(start).collect()
}

fn save(path: &Path, events: &[Event]) -> std::io::Result<()> {
    let parent = path.parent().ok_or(std::io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(parent)?;
    let mut temporary = tempfile::NamedTempFile::new_in(parent)?;
    serde_json::to_writer(temporary.as_file_mut(), events)?;
    temporary.persist(path).map(|_| ()).map_err(|error| error.error)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp_audit::new_correlation_id;

    #[test]
    fn round_trip_retains_only_recent_known_events_and_safe_codes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("diagnostics.json");
        let history = Diagnostics::default();
        let correlation = new_correlation_id();
        history.record(&correlation, "remotedesk_screenshot", "FOCUS_NOT_CONFIRMED", 12, 34);
        history.record(&new_correlation_id(), "remotedesk_press_key", "user-provided message", 2, 4);
        history.record(&new_correlation_id(), "unknown-with-input", "OK", 0, 1);
        let mut snapshot = history.snapshot();
        let mut expired = snapshot[0].clone();
        expired.timestamp_ms = 0;
        snapshot.push(expired);
        save(&path, &snapshot).unwrap();
        save(&path, &snapshot).unwrap();
        let loaded = load(&path);
        assert_eq!(loaded.len(), 2);
        assert_eq!(loaded[0].correlation_id, correlation);
        assert_eq!(loaded[0].execution_ms, 34);
        assert_eq!(loaded[1].code, "OPERATION_FAILED");
        let text = fs::read_to_string(&path).unwrap();
        assert!(!text.contains("user-provided message") && !text.contains("unknown-with-input"));
        let reopened = Diagnostics::open(path);
        let newest = new_correlation_id();
        reopened.record(&newest, "remotedesk_system_info", "OK", 1, 1);
        let until = std::time::Instant::now() + std::time::Duration::from_secs(2);
        while reopened.snapshot().len() < 3 && std::time::Instant::now() < until {
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let history = reopened.snapshot();
        assert_eq!(history.len(), 3);
        assert_eq!(history[0].correlation_id, correlation);
        assert_eq!(history[2].correlation_id, newest);
    }
}
