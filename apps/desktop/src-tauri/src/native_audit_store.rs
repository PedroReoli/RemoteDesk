//! Durable DPAPI outbox for the terminal native-session audit event.
use crate::{
    agent_identity::{dpapi, publish_key},
    agent_pairing::AgentCredentials,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use zeroize::Zeroizing;

const CONTEXT: &[u8] = b"remotedesk-native-audit-outbox:v1";
const MAX_RECORDS: usize = 4096;

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct NativeAuditPending {
    version: u8,
    pub origin: String,
    pub device_id: String,
    pub request_id: String,
    pub session_id: String,
    pub display_id: u32,
    pub control_enabled: bool,
}

impl NativeAuditPending {
    pub(crate) fn new(
        origin: String,
        device_id: String,
        request_id: String,
        session_id: String,
        display_id: u32,
        control_enabled: bool,
    ) -> Self {
        Self {
            version: 1,
            origin,
            device_id,
            request_id,
            session_id,
            display_id,
            control_enabled,
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Confirmation {
    key: String,
    resolution: String,
}

pub(crate) struct NativeAuditStore {
    root: Mutex<Option<PathBuf>>,
    fault: AtomicBool,
    cache: Mutex<Vec<(NativeAuditPending, bool)>>,
    #[cfg(test)]
    _test_directory: Option<tempfile::TempDir>,
}

impl Default for NativeAuditStore {
    fn default() -> Self {
        #[cfg(test)]
        {
            let directory = tempfile::tempdir().unwrap();
            return Self {
                root: Mutex::new(Some(directory.path().into())),
                fault: AtomicBool::new(false),
                cache: Mutex::new(Vec::new()),
                _test_directory: Some(directory),
            };
        }
        #[cfg(not(test))]
        Self {
            root: Mutex::new(None),
            fault: AtomicBool::new(false),
            cache: Mutex::new(Vec::new()),
        }
    }
}

fn key(record: &NativeAuditPending) -> String {
    format!(
        "{:x}",
        Sha256::digest(
            format!(
                "{}\0{}\0{}\0{}",
                record.origin, record.device_id, record.request_id, record.session_id
            )
            .as_bytes()
        )
    )
}

fn same(a: &NativeAuditPending, b: &NativeAuditPending) -> bool {
    a.origin == b.origin
        && a.device_id == b.device_id
        && a.request_id == b.request_id
        && a.session_id == b.session_id
        && a.display_id == b.display_id
        && a.control_enabled == b.control_enabled
}

fn read<T: serde::de::DeserializeOwned>(path: &Path) -> Result<T, String> {
    let metadata =
        fs::symlink_metadata(path).map_err(|_| "Registro de auditoria nativa indisponível.")?;
    if !metadata.is_file() || metadata.len() > 16384 {
        return Err("Registro de auditoria nativa inválido.".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(|_| "Registro de auditoria nativa não pode ser aberto.")?
        .take(16385)
        .read_to_end(&mut bytes)
        .map_err(|_| "Registro de auditoria nativa não pode ser lido.")?;
    if bytes.is_empty() || bytes.len() > 16384 {
        return Err("Registro de auditoria nativa incompleto.".into());
    }
    let plain = dpapi(&bytes, CONTEXT, false)?;
    serde_json::from_slice(&plain).map_err(|_| "Registro de auditoria nativa corrompido.".into())
}

fn write<T: Serialize>(root: &Path, name: &str, value: &T) -> Result<(), String> {
    let plain = Zeroizing::new(
        serde_json::to_vec(value).map_err(|_| "Falha ao serializar auditoria nativa.")?,
    );
    let encrypted = dpapi(&plain, CONTEXT, true)?;
    publish_key(root, &root.join(name), &encrypted)
}

impl NativeAuditStore {
    pub(crate) fn initialize(&self, path: PathBuf) -> Result<(), String> {
        *self
            .root
            .lock()
            .map_err(|_| "Fila de auditoria nativa indisponível.")? = Some(path.clone());
        let result = fs::create_dir_all(&path)
            .map_err(|_| "Não foi possível preparar a fila de auditoria nativa.".to_string())
            .and_then(|_| self.refresh());
        if result.is_err() {
            self.fault.store(true, Ordering::SeqCst);
        }
        result
    }

    fn root(&self) -> Result<PathBuf, String> {
        if self.fault.load(Ordering::SeqCst) {
            return Err("Fila de auditoria nativa falhou; nova sessão bloqueada.".into());
        }
        self.root
            .lock()
            .map_err(|_| "Fila de auditoria nativa indisponível.")?
            .clone()
            .ok_or("Fila de auditoria nativa não inicializada; nova sessão bloqueada.".into())
    }

    fn scan(&self, root: &Path) -> Result<Vec<(NativeAuditPending, bool)>, String> {
        let mut rows = Vec::new();
        let mut count = 0;
        for entry in fs::read_dir(root)
            .map_err(|_| "Não foi possível consultar a fila de auditoria nativa.")?
        {
            count += 1;
            if count > MAX_RECORDS * 3 {
                return Err("Fila de auditoria nativa excedeu o limite.".into());
            }
            let path = entry
                .map_err(|_| "Registro de auditoria nativa inacessível.")?
                .path();
            if path.extension().and_then(|value| value.to_str()) != Some("pending") {
                continue;
            }
            if rows.len() >= MAX_RECORDS {
                return Err("Limite da fila de auditoria nativa atingido.".into());
            }
            let record: NativeAuditPending = read(&path)?;
            let digest = key(&record);
            if record.version != 1
                || record.origin.len() > 2048
                || record.device_id.is_empty()
                || record.request_id.is_empty()
                || record.session_id.len() != 43
                || !record
                    .session_id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
                || path.file_stem().and_then(|value| value.to_str()) != Some(&digest)
            {
                return Err("Vínculo da auditoria nativa inválido.".into());
            }
            let ack_path = root.join(format!("{digest}.ack"));
            let confirmed = if ack_path.exists() {
                let ack: Confirmation = read(&ack_path)?;
                if ack.key != digest
                    || !matches!(ack.resolution.as_str(), "STOPPED" | "NOT_STARTED")
                {
                    return Err("Confirmação de auditoria nativa inválida.".into());
                }
                true
            } else {
                false
            };
            rows.push((record, confirmed));
        }
        Ok(rows)
    }

    pub(crate) fn refresh(&self) -> Result<(), String> {
        let result = self
            .root()
            .and_then(|root| self.scan(&root))
            .and_then(|rows| {
                *self
                    .cache
                    .lock()
                    .map_err(|_| "Índice da auditoria nativa indisponível.")? = rows;
                Ok(())
            });
        if result.is_err() {
            self.fault.store(true, Ordering::SeqCst);
        }
        result
    }

    pub(crate) fn record(&self, record: &NativeAuditPending) -> Result<(), String> {
        let result = (|| {
            let root = self.root()?;
            self.scan(&root)?;
            let digest = key(record);
            write(&root, &format!("{digest}.pending"), record)?;
            let saved: NativeAuditPending = read(&root.join(format!("{digest}.pending")))?;
            if !same(record, &saved) {
                return Err("Auditoria nativa persistida divergiu do vínculo.".into());
            }
            self.refresh()
        })();
        if result.is_err() {
            self.fault.store(true, Ordering::SeqCst);
        }
        result
    }

    pub(crate) fn confirm(
        &self,
        record: &NativeAuditPending,
        resolution: &str,
    ) -> Result<(), String> {
        let result = (|| {
            if !matches!(resolution, "STOPPED" | "NOT_STARTED") {
                return Err("Resolução de auditoria nativa inválida.".into());
            }
            let root = self.root()?;
            let digest = key(record);
            let saved: NativeAuditPending = read(&root.join(format!("{digest}.pending")))?;
            if !same(record, &saved) {
                return Err("Confirmação não corresponde à auditoria nativa.".into());
            }
            write(
                &root,
                &format!("{digest}.ack"),
                &Confirmation {
                    key: digest,
                    resolution: resolution.into(),
                },
            )?;
            self.refresh()
        })();
        if result.is_err() {
            self.fault.store(true, Ordering::SeqCst);
        }
        result
    }

    pub(crate) async fn reconcile(&self, credentials: &AgentCredentials) -> Result<(), String> {
        self.refresh()?;
        let pending: Vec<_> = self
            .cache
            .lock()
            .map_err(|_| "Índice da auditoria nativa indisponível.")?
            .iter()
            .filter(|(record, confirmed)| {
                !confirmed
                    && record.origin == credentials.origin
                    && record.device_id == credentials.device
            })
            .map(|(record, _)| record.clone())
            .collect();
        for record in pending {
            let resolution = crate::host_consent::record_native_event(
                credentials,
                &record.request_id,
                &record.session_id,
                "MEDIA_STOPPED",
                record.display_id,
                record.control_enabled,
            )
            .await?;
            self.confirm(&record, &resolution)?;
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "native_audit_tests.rs"]
mod tests;
