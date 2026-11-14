//! One DPAPI-protected journal per API origin/account. File lock spans HTTP calls.
use crate::agent_identity::{dpapi, fingerprint};
use ed25519_dalek::SigningKey;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
};
use zeroize::{Zeroize, Zeroizing};

#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Journal {
    pub version: u32,
    pub status: String,
    pub active: Option<[u8; 32]>,
    pub candidate: Option<[u8; 32]>,
    pub expected: Option<u32>,
}
impl Drop for Journal {
    fn drop(&mut self) {
        self.active.zeroize();
        self.candidate.zeroize();
    }
}
pub struct Store {
    path: PathBuf,
    context: String,
    _lock: File,
}
impl Store {
    pub fn open(root: &Path, origin: &str, user: &str) -> Result<Self, String> {
        if user.is_empty() || user.len() > 128 || user.chars().any(char::is_control) {
            return Err("Conta inválida.".into());
        }
        std::fs::create_dir_all(root).map_err(|_| "Armazenamento do operador indisponível.")?;
        let context = serde_json::to_string(&("remotedesk-operator-store:v1", origin, user))
            .map_err(|_| "Contexto inválido.")?;
        let name = format!("{:x}", Sha256::digest(context.as_bytes()));
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(root.join(format!("{name}.lock")))
            .map_err(|_| "Lock do operador indisponível.")?;
        lock.try_lock()
            .map_err(|_| "Outra operação do operador está em andamento.")?;
        Ok(Self {
            path: root.join(format!("{name}.dpapi")),
            context,
            _lock: lock,
        })
    }
    pub fn load(&self) -> Result<Journal, String> {
        if !self.path.exists() {
            return Ok(Journal {
                status: "NOT_REGISTERED".into(),
                ..Default::default()
            });
        }
        let meta = std::fs::symlink_metadata(&self.path).map_err(|_| "Identidade indisponível.")?;
        if !meta.is_file() || meta.len() > 16384 {
            return Err("Identidade local inválida; não foi substituída.".into());
        }
        let mut bytes = Vec::new();
        File::open(&self.path)
            .map_err(|_| "Identidade indisponível.")?
            .take(16385)
            .read_to_end(&mut bytes)
            .map_err(|_| "Leitura incompleta da identidade.")?;
        if bytes.is_empty() || bytes.len() > 16384 {
            return Err("Identidade local inválida.".into());
        }
        let plaintext = dpapi(&bytes, self.context.as_bytes(), false)?;
        let journal: Journal =
            serde_json::from_slice(&plaintext).map_err(|_| "Journal do operador inválido.")?;
        let valid_shape = match journal.status.as_str() {
            "NOT_REGISTERED" => {
                journal.version == 0
                    && journal.active.is_none()
                    && journal.candidate.is_none()
                    && journal.expected.is_none()
            }
            "REGISTERED" => {
                journal.version > 0
                    && journal.active.is_some()
                    && journal.candidate.is_none()
                    && journal.expected.is_none()
            }
            "REGISTER_PENDING" => {
                journal.candidate.is_some() && journal.expected.is_some_and(|v| v <= 2147483646)
            }
            "REVOKED" => {
                journal.active.is_none()
                    && journal.candidate.is_none()
                    && journal.expected.is_none()
            }
            "REVOKE_PENDING" => true,
            _ => false,
        };
        if !valid_shape
            || !matches!(
                journal.status.as_str(),
                "NOT_REGISTERED" | "REGISTER_PENDING" | "REGISTERED" | "REVOKE_PENDING" | "REVOKED"
            )
            || journal.version > 2147483647
        {
            return Err("Estado do operador inválido.".into());
        }
        Ok(journal)
    }
    pub fn save(&self, journal: &Journal) -> Result<(), String> {
        let plain = Zeroizing::new(
            serde_json::to_vec(journal).map_err(|_| "Não foi possível preparar a identidade.")?,
        );
        let encrypted = dpapi(&plain, self.context.as_bytes(), true)?;
        let mut temp =
            tempfile::NamedTempFile::new_in(self.path.parent().ok_or("Diretório inválido.")?)
                .map_err(|_| "Falha ao preparar gravação.")?;
        temp.write_all(&encrypted)
            .and_then(|_| temp.as_file().sync_all())
            .map_err(|_| "Falha ao gravar identidade; operação bloqueada.")?;
        temp.persist(&self.path)
            .map_err(|_| "Falha ao publicar identidade; operação bloqueada.")?;
        Ok(())
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperatorStatus {
    pub origin: String,
    pub user_id: String,
    pub version: u32,
    pub status: String,
    pub fingerprint: String,
    pub public_key: String,
}
pub fn status(origin: &str, user: &str, j: &Journal) -> Result<OperatorStatus, String> {
    let key = j.candidate.as_ref().or(j.active.as_ref());
    Ok(OperatorStatus {
        origin: origin.into(),
        user_id: user.into(),
        version: j.version,
        status: j.status.clone(),
        fingerprint: key
            .map(|s| fingerprint(&SigningKey::from_bytes(s)))
            .transpose()?
            .unwrap_or_default(),
        public_key: key
            .map(|s| crate::agent_identity::public_key(&SigningKey::from_bytes(s)))
            .transpose()?
            .unwrap_or_default(),
    })
}
