use crate::{
    native_device::{Device, NativeDevice},
    native_lease::{Binding, HumanGrant, Lease, MonitorStamp},
};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
pub const FRAME_TTL: Duration = Duration::from_secs(30);
pub const MAX_FRAMES: usize = 8;
pub const SCREENSHOT_MIN_INTERVAL: Duration = Duration::from_millis(500);
pub const INPUT_RATE_WINDOW: Duration = Duration::from_secs(1);
pub const MAX_INPUTS_PER_SECOND: u32 = 20;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPermissions {
    pub system_info: bool,
    pub processes_read: bool,
    pub processes_manage: bool,
    pub files_read: bool,
    pub files_write: bool,
    pub screen_view: bool,
    pub input_control: bool,
    pub execute_catalog: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientIdentity {
    pub mode: String,
    pub subject: Option<String>,
    pub client_id: Option<String>,
    pub client_name: Option<String>,
    pub client_version: Option<String>,
}

impl ClientIdentity {
    pub fn display_label(&self) -> String {
        let name = self
            .client_name
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or("cliente-mcp");
        match (&self.subject, &self.client_id) {
            (Some(sub), Some(cid)) => format!("{}:{sub} ({cid} / {name})", self.mode),
            (Some(sub), None) => format!("{}:{sub} ({name})", self.mode),
            (None, Some(cid)) => format!("{}:{cid} ({name})", self.mode),
            (None, None) => format!("{}:{name}", self.mode),
        }
    }
}

#[derive(Clone, Debug)]
pub struct AgentFrame {
    pub frame_id: String,
    pub monitor: MonitorStamp,
    pub image_width: u32,
    pub image_height: u32,
    pub captured_at: Instant,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGrant {
    pub id: String,
    pub label: String,
    pub path: String,
    pub read_only: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSessionSnapshot {
    pub session_id: String,
    pub active: bool,
    pub revoked: bool,
    pub control_paused: bool,
    pub remaining_seconds: u64,
    pub infinite: bool,
    pub client: ClientIdentity,
    pub permissions: AgentPermissions,
    pub authorized_dir: Option<String>,
    pub workspaces: Vec<WorkspaceGrant>,
    pub approved_monitors: Vec<u32>,
    pub selected_monitor: Option<MonitorStamp>,
}

pub struct AgentSessionInner {
    pub session_id: String,
    pub generation: u64,
    pub active: bool,
    pub revoked: bool,
    pub control_paused: bool,
    pub expires: Instant,
    pub infinite: bool,
    pub client: ClientIdentity,
    pub permissions: AgentPermissions,
    pub authorized_dir: Option<PathBuf>,
    pub workspaces: Vec<(String, PathBuf, bool)>,
    pub approved_monitors: Vec<u32>,
    pub selected_monitor: Option<MonitorStamp>,
    pub frames: VecDeque<AgentFrame>,
    pub keyboard_target: Option<(isize, u32)>,
    pub last_screenshot_at: Option<Instant>,
    pub input_window_start: Option<Instant>,
    pub input_window_count: u32,
    pub lease: Option<Arc<Lease>>,
    pub device: Option<NativeDevice>,
}

#[derive(Default)]
pub struct AgentSessionManager {
    inner: Mutex<Option<AgentSessionInner>>,
    consent_ui: Mutex<Option<Arc<crate::mcp_consent_ui::ConsentPromptManager>>>,
    pub(crate) control: Mutex<crate::mcp_control_state::ControlRuntime>,
}

impl AgentSessionManager {
    pub fn set_consent_ui(&self, ui: Option<Arc<crate::mcp_consent_ui::ConsentPromptManager>>) {
        if let Ok(mut guard) = self.consent_ui.lock() {
            *guard = ui;
        }
    }

    pub async fn confirm(&self, title: &str, summary: &str, details: &str) -> bool {
        self.set_awaiting_confirmation(true);
        let ui = self.consent_ui.lock().ok().and_then(|g| g.clone());
        let ok = crate::mcp_consent_ui::request_styled_consent(ui.as_ref(), title, summary, details).await;
        self.set_awaiting_confirmation(false);
        ok
    }
}

pub fn random_token_id(prefix: &str) -> String {
    let mut bytes = [0u8; 16];
    OsRng.fill_bytes(&mut bytes);
    let mut out = String::with_capacity(prefix.len() + 32);
    out.push_str(prefix);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn session_fingerprint(session_id: &str, client: &ClientIdentity) -> String {
    let mut hasher = Sha256::new();
    hasher.update(session_id.as_bytes());
    hasher.update(b"|");
    hasher.update(client.mode.as_bytes());
    hasher.update(b"|");
    hasher.update(client.subject.as_deref().unwrap_or("").as_bytes());
    hasher.update(b"|");
    hasher.update(client.client_id.as_deref().unwrap_or("").as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

impl AgentSessionInner {
    pub fn is_live(&self) -> bool {
        self.active && !self.revoked && Instant::now() < self.expires
    }

    pub fn snapshot(&self) -> AgentSessionSnapshot {
        let remaining_seconds = if self.is_live() {
            self.expires
                .saturating_duration_since(Instant::now())
                .as_secs()
        } else {
            0
        };
        AgentSessionSnapshot {
            session_id: self.session_id.clone(),
            active: self.is_live(),
            revoked: self.revoked,
            control_paused: self.control_paused,
            remaining_seconds,
            infinite: self.infinite,
            client: self.client.clone(),
            permissions: self.permissions,
            authorized_dir: self
                .authorized_dir
                .as_ref()
                .map(|p| p.to_string_lossy().into_owned()),
            workspaces: self
                .workspaces
                .iter()
                .map(|(id, p, ro)| WorkspaceGrant {
                    id: id.clone(),
                    label: p
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned())
                        .unwrap_or_else(|| p.to_string_lossy().into_owned()),
                    path: p.to_string_lossy().into_owned(),
                    read_only: *ro,
                })
                .collect(),
            approved_monitors: self.approved_monitors.clone(),
            selected_monitor: self.selected_monitor.clone(),
        }
    }

    pub fn record_frame(
        &mut self,
        monitor: MonitorStamp,
        image_width: u32,
        image_height: u32,
    ) -> String {
        let now = Instant::now();
        while let Some(front) = self.frames.front() {
            if now.saturating_duration_since(front.captured_at) > FRAME_TTL
                || self.frames.len() >= MAX_FRAMES
            {
                self.frames.pop_front();
            } else {
                break;
            }
        }
        let frame_id = random_token_id("frm_");
        self.frames.push_back(AgentFrame {
            frame_id: frame_id.clone(),
            monitor,
            image_width,
            image_height,
            captured_at: now,
        });
        frame_id
    }

    pub fn find_fresh_frame(&self, frame_id: &str) -> Result<AgentFrame, String> {
        let frame = self
            .frames
            .iter()
            .find(|f| f.frame_id == frame_id)
            .ok_or_else(|| {
                "Quadro não encontrado ou já expirado. Capture uma nova tela com remotedesk_screenshot."
                    .to_owned()
            })?;
        if frame.captured_at.elapsed() > FRAME_TTL {
            return Err(
                "Quadro expirado (acima de 30s). Capture uma nova tela com remotedesk_screenshot."
                    .to_owned(),
            );
        }
        Ok(frame.clone())
    }

    pub fn check_input_rate(&mut self) -> Result<(), String> {
        let now = Instant::now();
        match self.input_window_start {
            Some(start) if now.duration_since(start) < INPUT_RATE_WINDOW => {
                if self.input_window_count >= MAX_INPUTS_PER_SECOND {
                    return Err(
                        "Limite de taxa de entrada excedido (máx. 20 ações/s). Aguarde um instante."
                            .to_owned(),
                    );
                }
                self.input_window_count += 1;
            }
            _ => {
                self.input_window_start = Some(now);
                self.input_window_count = 1;
            }
        }
        Ok(())
    }

    pub fn release_device(&mut self) {
        if let Some(lease) = self.lease.take() {
            lease.stop();
        }
        if let Some(mut dev) = self.device.take() {
            let _ = dev.release();
        }
        self.frames.clear();
        self.keyboard_target = None;
    }
}

impl AgentSessionManager {
    pub fn start_or_update_client(
        &self,
        mode: &str,
        expires: Instant,
        subject: Option<String>,
        client_id: Option<String>,
        client_name: Option<String>,
        client_version: Option<String>,
    ) {
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        match guard.as_mut() {
            Some(existing) if existing.is_live() && existing.client.mode == mode && (
                (existing.client.subject.is_none() && existing.client.client_id.is_none() && existing.permissions == AgentPermissions::default())
                    || (existing.client.subject == subject && existing.client.client_id == client_id)
            ) => {
                existing.keyboard_target = None;
                if subject.is_some() {
                    existing.client.subject = subject;
                }
                if client_id.is_some() {
                    existing.client.client_id = client_id;
                }
                if client_name.is_some() {
                    existing.client.client_name = client_name;
                }
                if client_version.is_some() {
                    existing.client.client_version = client_version;
                }
            }
            _ => {
                if let Some(old) = guard.as_mut() { old.release_device(); }
                *guard = Some(AgentSessionInner {
                    session_id: random_token_id("agt_"),
                    generation: 1,
                    active: true,
                    revoked: false,
                    control_paused: false,
                    expires,
                    infinite: false,
                    client: ClientIdentity {
                        mode: mode.to_owned(),
                        subject,
                        client_id,
                        client_name,
                        client_version,
                    },
                    permissions: AgentPermissions::default(),
                    authorized_dir: None,
                    workspaces: Vec::new(),
                    approved_monitors: Vec::new(),
                    selected_monitor: None,
                    frames: VecDeque::new(),
                    keyboard_target: None,
                    last_screenshot_at: None,
                    input_window_start: None,
                    input_window_count: 0,
                    lease: None,
                    device: None,
                });
            }
        }
    }

    pub fn snapshot(&self) -> Option<AgentSessionSnapshot> {
        let mut guard = self.inner.lock().ok()?;
        let session = guard.as_mut()?;
        if !session.is_live() {
            session.release_device();
        }
        Some(session.snapshot())
    }

    pub fn permissions(&self) -> AgentPermissions {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.as_ref().filter(|s| s.is_live()).map(|s| s.permissions))
            .unwrap_or_default()
    }

    pub fn identity_label(&self) -> String {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|s| s.client.display_label()))
            .unwrap_or_else(|| "desconhecido".to_owned())
    }

    pub fn pause_control(&self) -> Result<AgentSessionSnapshot, String> {
        let snap = {
            let mut guard = self.inner.lock().map_err(|_| "Sessão indisponível.")?;
            let session = guard.as_mut().ok_or("Nenhuma sessão de agente ativa.")?;
            session.control_paused = true;
            if let Some(lease) = &session.lease {
                lease.pause_control();
            }
            if let Some(dev) = session.device.as_mut() {
                let _ = dev.release();
            }
            session.snapshot()
        };
        if let Ok(mut ctrl) = self.control.lock() {
            ctrl.state = crate::mcp_control_state::ControlState::Paused;
            if ctrl.pause_origin == crate::mcp_control_state::PauseOrigin::None {
                ctrl.pause_origin = crate::mcp_control_state::PauseOrigin::UserPaused;
                ctrl.pause_reason = Some("Pausado pelo usuário".to_owned());
            }
            ctrl.current_operation = None;
        }
        self.sync_overlay();
        Ok(snap)
    }

    pub fn resume_control(&self) -> Result<AgentSessionSnapshot, String> {
        let snap = {
            let mut guard = self.inner.lock().map_err(|_| "Sessão indisponível.")?;
            let session = guard
                .as_mut()
                .filter(|s| s.is_live())
                .ok_or("Nenhuma sessão de agente ativa.")?;
            if !session.permissions.input_control {
                return Err("Permissão de controle de entrada não concedida.".to_owned());
            }
            let monitor = session
                .selected_monitor
                .clone()
                .ok_or("Nenhum monitor autorizado selecionado.")?;
            let lease = build_agent_lease(
                &session.session_id,
                session.generation + 1,
                &session.client,
                session.expires,
                monitor.clone(),
                true,
            )?;
            session.generation += 1;
            session.release_device();
            session.lease = Some(lease);
            session.control_paused = false;
            session.snapshot()
        };
        if let Ok(mut ctrl) = self.control.lock() {
            ctrl.human_priority_paused = false;
            ctrl.pause_origin = crate::mcp_control_state::PauseOrigin::None;
            ctrl.pause_reason = None;
            ctrl.state = crate::mcp_control_state::ControlState::Active;
        }
        self.sync_overlay();
        Ok(snap)
    }

    pub fn revoke(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(session) = guard.as_mut() {
                session.revoked = true;
                session.active = false;
                session.control_paused = true;
                session.permissions = AgentPermissions::default();
                session.authorized_dir = None;
                session.workspaces.clear();
                session.approved_monitors.clear();
                session.selected_monitor = None;
                session.release_device();
            }
        }
        crate::mcp_tools_browser::browser_manager().stop();
        self.sync_overlay();
    }

    pub fn with_session<T>(
        &self,
        f: impl FnOnce(&mut AgentSessionInner) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Sessão de agente indisponível.".to_owned())?;
        let session = guard
            .as_mut()
            .ok_or_else(|| "Nenhuma sessão de agente ativa.".to_owned())?;
        if !session.is_live() {
            session.release_device();
            return Err("Sessão de agente encerrada ou expirada.".to_owned());
        }
        f(session)
    }

    pub fn set_duration_state(&self, expires: Instant, infinite: bool) -> Result<AgentSessionSnapshot, String> {
        self.with_session(|s| {
            s.expires = expires;
            s.infinite = infinite;
            if let Some(monitor) = s.selected_monitor.clone() {
                s.generation += 1;
                s.release_device();
                s.lease = Some(build_agent_lease(
                    &s.session_id,
                    s.generation,
                    &s.client,
                    s.expires,
                    monitor,
                    s.permissions.input_control && !s.control_paused,
                )?);
            }
            Ok(s.snapshot())
        })
    }

    pub fn set_permissions_direct(
        &self,
        permissions: AgentPermissions,
        authorized_dir: Option<PathBuf>,
        selected_monitor: Option<MonitorStamp>,
        approved_monitor_ids: Option<Vec<u32>>,
        consent_binding: Option<(&str, &ClientIdentity)>,
    ) -> Result<AgentSessionSnapshot, String> {
        self.with_session(|session| {
            if consent_binding.is_some_and(|(id, client)| session.session_id != id || &session.client != client) {
                return Err("O cliente MCP mudou durante a confirmação. Autorize novamente.".into());
            }
            let monitor = if permissions.screen_view {
                selected_monitor.or_else(|| session.selected_monitor.clone())
            } else {
                None
            };
            let generation = session.generation + 1;
            let lease = monitor.as_ref().map(|stamp| {
                build_agent_lease(
                    &session.session_id,
                    generation,
                    &session.client,
                    session.expires,
                    stamp.clone(),
                    permissions.input_control && !session.control_paused,
                )
            }).transpose()?;

            session.permissions = permissions;
            if let Some(dir) = authorized_dir {
                session.authorized_dir = Some(dir.clone());
                let id = session.workspaces.iter().position(|(_, path, _)| path == &dir)
                    .map_or_else(|| random_token_id("ws_"), |index| session.workspaces.remove(index).0);
                session.workspaces.insert(0, (id, dir, !permissions.files_write));
            }
            if !permissions.files_read && !permissions.files_write {
                session.authorized_dir = None;
                session.workspaces.clear();
            }
            if let Some(ids) = approved_monitor_ids {
                session.approved_monitors = ids;
            }
            if let Some(stamp) = &monitor {
                if !session.approved_monitors.contains(&stamp.id) {
                    session.approved_monitors.push(stamp.id);
                }
            } else if !permissions.screen_view {
                session.approved_monitors.clear();
            }
            session.release_device();
            session.generation = generation;
            session.selected_monitor = monitor;
            session.lease = lease;
            Ok(session.snapshot())
        })
    }

    pub fn add_workspace(
        &self,
        path: PathBuf,
        read_only: bool,
    ) -> Result<AgentSessionSnapshot, String> {
        self.with_session(|s| {
            s.permissions.files_read = true;
            if !read_only {
                s.permissions.files_write = true;
            }
            if let Some(existing) = s.workspaces.iter_mut().find(|(_, p, _)| p == &path) {
                existing.2 = read_only;
            } else {
                s.workspaces.push((random_token_id("ws_"), path.clone(), read_only));
            }
            if s.authorized_dir.is_none() {
                s.authorized_dir = Some(path);
            }
            Ok(s.snapshot())
        })
    }

    pub fn remove_workspace(&self, id: &str) -> Result<AgentSessionSnapshot, String> {
        self.with_session(|s| {
            s.workspaces.retain(|(wid, _, _)| wid != id);
            s.authorized_dir = s.workspaces.first().map(|(_, p, _)| p.clone());
            if s.workspaces.is_empty() {
                s.permissions.files_read = false;
                s.permissions.files_write = false;
            }
            Ok(s.snapshot())
        })
    }

    pub fn resolve_workspace(
        &self,
        workspace_id: Option<&str>,
        require_write: bool,
    ) -> Result<PathBuf, String> {
        self.with_session(|s| {
            if let Some(wid) = workspace_id {
                let (_, path, ro) = s
                    .workspaces
                    .iter()
                    .find(|(id, _, _)| id == wid)
                    .ok_or_else(|| format!("Workspace '{wid}' não encontrado ou revogado."))?;
                if require_write && *ro {
                    return Err("Workspace autorizado apenas para leitura.".to_owned());
                }
                return Ok(path.clone());
            }
            if let Some((_, path, ro)) = s.workspaces.first() {
                if require_write && *ro {
                    return Err("Workspace autorizado apenas para leitura.".to_owned());
                }
                return Ok(path.clone());
            }
            s.authorized_dir
                .clone()
                .ok_or_else(|| "Nenhuma pasta autorizada selecionada.".to_owned())
        })
    }
}

pub fn build_agent_lease(
    session_id: &str,
    generation: u64,
    client: &ClientIdentity,
    expires: Instant,
    monitor: MonitorStamp,
    control: bool,
) -> Result<Arc<Lease>, String> {
    let binding = Binding {
        origin: "mcp://local-agent".to_owned(),
        request_id: session_id.to_owned(),
        operator_id: client.display_label(),
        device_id: "local-windows".to_owned(),
        scope: if control { "CONTROL" } else { "VIEW" }.to_owned(),
        generation,
        peer_fingerprint: session_fingerprint(session_id, client),
    };
    let lease = Arc::new(Lease::new_agent(binding.clone(), expires));
    lease.confirmed();
    lease.refresh_guard(true);
    lease.fresh_pong();
    let grant = HumanGrant::from_dialog(binding, monitor);
    lease.authorize(grant)?;
    Ok(lease)
}

#[cfg(windows)]
pub fn confirm_windows_dialog(title: &str, body: &str) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_SYSTEMMODAL, MB_YESNO,
    };
    let text: Vec<u16> = body.encode_utf16().chain(Some(0)).collect();
    let title: Vec<u16> = title.encode_utf16().chain(Some(0)).collect();
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            text.as_ptr(),
            title.as_ptr(),
            MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING | MB_SYSTEMMODAL,
        ) == IDYES
    }
}

#[cfg(not(windows))]
pub fn confirm_windows_dialog(_title: &str, _body: &str) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_tracks_permissions_pause_and_revoke() {
        let mgr = AgentSessionManager::default();
        mgr.start_or_update_client(
            "oauth",
            Instant::now() + Duration::from_secs(600),
            Some("owner".into()),
            Some("cid-1".into()),
            Some("ChatGPT".into()),
            None,
        );
        let snap = mgr.snapshot().unwrap();
        assert!(snap.active);
        assert!(!snap.revoked);
        assert!(!snap.permissions.screen_view);

        let perms = AgentPermissions {
            system_info: true,
            files_read: true,
            ..Default::default()
        };
        let snap = mgr
            .set_permissions_direct(perms, Some(PathBuf::from("C:\\temp")), None, None, None)
            .unwrap();
        assert!(snap.permissions.system_info);
        assert!(snap.permissions.files_read);

        let paused = mgr.pause_control().unwrap();
        assert!(paused.control_paused);

        mgr.revoke();
        let after = mgr.snapshot().unwrap();
        assert!(!after.active);
        assert!(after.revoked);
        assert!(!after.permissions.system_info);
        assert!(after.authorized_dir.is_none());
    }

    #[test]
    fn agent_lease_remains_valid_past_one_second_and_honors_pause_and_stop() {
        let client = ClientIdentity {
            mode: "oauth".into(),
            subject: Some("owner".into()),
            client_id: Some("cid".into()),
            ..Default::default()
        };
        let stamp = MonitorStamp {
            id: 1,
            name: "M1".into(),
            x: 0,
            y: 0,
            width: 1920,
            height: 1080,
        };
        let lease = build_agent_lease(
            "agt_test",
            1,
            &client,
            Instant::now() + Duration::from_secs(60),
            stamp,
            true,
        )
        .unwrap();
        std::thread::sleep(Duration::from_millis(1100));
        assert!(lease.check(false).is_ok());
        assert!(lease.check(true).is_ok());

        lease.pause_control();
        assert!(lease.check(false).is_ok());
        assert!(lease.check(true).is_err());

        lease.stop();
        assert!(lease.check(false).is_err());
    }
}
