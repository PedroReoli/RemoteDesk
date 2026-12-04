//! A locally approved grant saved at orderly exit and consumed on OAuth reconnect.
use crate::{
    agent_identity::dpapi,
    mcp_agent_session::{AgentPermissions, AgentSessionManager},
    mcp_oauth_store::{epoch_ms_to_instant, instant_to_epoch_ms, TOKEN_TTL},
    native_lease::MonitorStamp,
    native_monitor::exact_monitor,
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{Read, Write},
    path::PathBuf,
    time::Instant,
};
use zeroize::Zeroizing;

const CONTEXT: &[u8] = b"remotedesk-mcp-resume-v1";
const MAX_RECORD_BYTES: u64 = 64 * 1024;
const STORE_ERROR: &str = "Não foi possível acessar a autorização guardada neste Windows.";

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct ResumeClient {
    pub issuer: String,
    pub resource: String,
    pub subject: String,
    pub client_id: String,
}

#[derive(Clone)]
pub(crate) struct ResumeStore(pub PathBuf);

#[derive(Serialize, Deserialize)]
pub(crate) struct SavedGrant {
    client: ResumeClient,
    permissions: AgentPermissions,
    expires_ms: u64,
    monitors: Vec<MonitorStamp>,
    paused: bool,
}

impl ResumeStore {
    pub fn for_current_user() -> Option<Self> {
        std::env::var_os("LOCALAPPDATA").map(|root| {
            Self(
                PathBuf::from(root)
                    .join("Domus RemoteDesk")
                    .join("mcp-grant.dpapi"),
            )
        })
    }

    pub fn clear(&self) -> Result<(), &'static str> {
        match fs::remove_file(&self.0) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err(STORE_ERROR),
        }
    }

    pub fn save(&self, grant: &SavedGrant) -> Result<(), &'static str> {
        let plain = Zeroizing::new(serde_json::to_vec(grant).map_err(|_| STORE_ERROR)?);
        let encrypted = dpapi(&plain, CONTEXT, true).map_err(|_| STORE_ERROR)?;
        if encrypted.len() as u64 > MAX_RECORD_BYTES {
            return Err(STORE_ERROR);
        }
        let dir = self.0.parent().ok_or(STORE_ERROR)?;
        fs::create_dir_all(dir).map_err(|_| STORE_ERROR)?;
        let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|_| STORE_ERROR)?;
        temp.write_all(&encrypted)
            .and_then(|_| temp.as_file().sync_all())
            .map_err(|_| STORE_ERROR)?;
        temp.persist(&self.0).map_err(|_| STORE_ERROR)?;
        Ok(())
    }

    pub fn take_for(
        &self,
        owner: Option<&ResumeClient>,
    ) -> Result<Option<SavedGrant>, &'static str> {
        let file = match fs::File::open(&self.0) {
            Ok(file) => file,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err(STORE_ERROR),
        };
        let mut buf = Vec::new();
        file.take(MAX_RECORD_BYTES + 1)
            .read_to_end(&mut buf)
            .map_err(|_| STORE_ERROR)?;
        let saved = (buf.len() as u64 <= MAX_RECORD_BYTES)
            .then(|| dpapi(&buf, CONTEXT, false).ok())
            .flatten()
            .and_then(|plain| serde_json::from_slice::<SavedGrant>(&plain).ok());
        if let Some(grant) = saved.filter(|grant| grant.expires().is_some()) {
            if owner != Some(&grant.client) {
                return Err("Há uma autorização guardada para outro cliente OAuth. Revogue-a no RemoteDesk para trocar de cliente.");
            }
            self.clear()?;
            return Ok(Some(grant));
        }
        self.clear()?;
        Ok(None)
    }
}

impl SavedGrant {
    pub fn from_session(
        session: &AgentSessionManager,
        client: ResumeClient,
        approved_stamps: &[MonitorStamp],
    ) -> Option<Self> {
        session
            .with_session(|s| {
                let mut monitors: Vec<_> = approved_stamps
                    .iter()
                    .filter(|stamp| {
                        s.permissions.screen_view && s.approved_monitors.contains(&stamp.id)
                    })
                    .cloned()
                    .collect();
                monitors.sort_by_key(|stamp| s.selected_monitor.as_ref() != Some(stamp));
                let grant = Self {
                    client,
                    permissions: s.permissions,
                    expires_ms: instant_to_epoch_ms(s.expires.min(Instant::now() + TOKEN_TTL)),
                    monitors,
                    paused: s.control_paused,
                };
                s.active = false;
                s.release_device();
                Ok(grant)
            })
            .ok()
            .filter(|grant| grant.permissions != AgentPermissions::default())
    }

    pub fn expires(&self) -> Option<Instant> {
        epoch_ms_to_instant(self.expires_ms).filter(|expiry| *expiry <= Instant::now() + TOKEN_TTL)
    }

    pub fn restore(
        self,
        session: &AgentSessionManager,
        expires: Instant,
    ) -> Result<Vec<MonitorStamp>, String> {
        let monitors: Vec<_> = self
            .monitors
            .into_iter()
            .filter(|saved| exact_monitor(saved.id).is_ok_and(|(_, current)| current == *saved))
            .collect();
        let monitor = monitors.first().cloned();
        let mut permissions = self.permissions;
        if monitor.is_none() {
            permissions.screen_view = false;
            permissions.input_control = false;
        }
        if self.paused {
            session.pause_control()?;
        }
        session.set_duration_state(expires, false)?;
        let ids = monitors.iter().map(|m| m.id).collect();
        session.set_permissions_direct(permissions, None, monitor, Some(ids), None)?;
        session.sync_overlay();
        Ok(monitors)
    }
}
