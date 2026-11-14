//! Append-only DPAPI tombstones. Neither successful reconciliation nor restart restores consent.
use crate::{
    agent_identity::{dpapi, publish_key},
    host_consent::Request,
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
const CONTEXT: &[u8] = b"remotedesk-revocation-store:v1";
const MAX_RECORDS: usize = 4096;

#[derive(Clone, Serialize, Deserialize)]
pub struct Revocation {
    version: u8,
    pub origin: String,
    pub request: Request,
    pub intention: String,
}

#[cfg(test)]
#[path = "revocation_tests.rs"]
mod tests;
#[derive(Serialize, Deserialize)]
struct Confirmation {
    key: String,
    resolution: String,
}
pub struct RevocationStore {
    root: Mutex<Option<PathBuf>>,
    fault: AtomicBool,
    cache: Mutex<Vec<(Revocation, Option<String>)>>,
    #[cfg(test)]
    _test_directory: Option<tempfile::TempDir>,
}
impl Default for RevocationStore {
    fn default() -> Self {
        #[cfg(test)]
        {
            let dir = tempfile::tempdir().unwrap();
            return Self {
                root: Mutex::new(Some(dir.path().into())),
                fault: AtomicBool::new(false),
                cache: Mutex::new(Vec::new()),
                _test_directory: Some(dir),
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
fn key(origin: &str, request: &Request) -> String {
    format!(
        "{:x}",
        Sha256::digest(format!("{origin}\0{}\0{}", request.device_id, request.id).as_bytes())
    )
}
fn same(a: &Revocation, b: &Revocation) -> bool {
    a.origin == b.origin
        && a.request.id == b.request.id
        && a.request.device_id == b.request.device_id
        && a.request.operator_id == b.request.operator_id
        && a.request.scope == b.request.scope
        && a.request.expires_at == b.request.expires_at
}
fn read<T: serde::de::DeserializeOwned>(path: &Path) -> Result<T, String> {
    let meta = fs::symlink_metadata(path).map_err(|_| "Registro de bloqueio indisponível.")?;
    if !meta.is_file() || meta.len() > 16384 {
        return Err("Registro de bloqueio inválido; acesso negado.".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(|_| "Registro de bloqueio não pode ser aberto.")?
        .take(16385)
        .read_to_end(&mut bytes)
        .map_err(|_| "Registro de bloqueio não pode ser lido.")?;
    if bytes.is_empty() || bytes.len() > 16384 {
        return Err("Registro de bloqueio incompleto; acesso negado.".into());
    }
    let plain = dpapi(&bytes, CONTEXT, false)?;
    serde_json::from_slice(&plain)
        .map_err(|_| "Registro de bloqueio corrompido; acesso negado.".into())
}
fn write<T: Serialize>(root: &Path, name: &str, value: &T) -> Result<(), String> {
    let plain =
        Zeroizing::new(serde_json::to_vec(value).map_err(|_| "Falha ao serializar o bloqueio.")?);
    let encrypted = dpapi(&plain, CONTEXT, true)?;
    publish_key(root, &root.join(name), &encrypted)
}
impl RevocationStore {
    pub fn initialize(&self, path: PathBuf) -> Result<(), String> {
        *self
            .root
            .lock()
            .map_err(|_| "Armazenamento local indisponível.")? = Some(path.clone());
        let result = fs::create_dir_all(&path)
            .map_err(|_| "Não foi possível preparar bloqueios persistentes.".to_string())
            .and_then(|_| self.refresh());
        if result.is_err() {
            self.fault.store(true, Ordering::SeqCst);
        }
        result
    }
    fn root(&self) -> Result<PathBuf, String> {
        if self.fault.load(Ordering::SeqCst) {
            return Err("Armazenamento de bloqueios falhou. Reconexão negada; preserve os arquivos para recuperação.".into());
        }
        self.root
            .lock()
            .map_err(|_| "Armazenamento local indisponível.")?
            .clone()
            .ok_or("Armazenamento persistente não inicializado; reconexão negada.".into())
    }
    fn scan(&self, root: &Path) -> Result<Vec<(Revocation, Option<String>)>, String> {
        let mut rows = Vec::new();
        let mut count = 0;
        for entry in
            fs::read_dir(root).map_err(|_| "Não foi possível consultar bloqueios persistentes.")?
        {
            count += 1;
            if count > MAX_RECORDS * 3 {
                return Err(
                    "Armazenamento de bloqueios excedeu o limite; reconexão negada.".into(),
                );
            }
            let path = entry
                .map_err(|_| "Registro de bloqueio inacessível.")?
                .path();
            if path.extension().and_then(|v| v.to_str()) != Some("intent") {
                continue;
            }
            if rows.len() + 1 >= MAX_RECORDS {
                return Err(
                    "Limite de bloqueios atingido; reconexão negada até manutenção autorizada."
                        .into(),
                );
            }
            let record: Revocation = read(&path)?;
            let digest = key(&record.origin, &record.request);
            if record.version != 1
                || !matches!(record.intention.as_str(), "DENY" | "REVOKE")
                || path.file_stem().and_then(|v| v.to_str()) != Some(&digest)
            {
                return Err("Vínculo do bloqueio persistente inválido.".into());
            }
            let ack = root.join(format!("{digest}.ack"));
            let resolution = if ack.exists() {
                let ack: Confirmation = read(&ack)?;
                if ack.key != digest
                    || !matches!(
                        ack.resolution.as_str(),
                        "REVOKED" | "DENIED" | "SERVER_CLOSED_OR_EXPIRED"
                    )
                {
                    return Err("Confirmação persistente inválida.".into());
                }
                Some(ack.resolution)
            } else {
                None
            };
            rows.push((record, resolution));
        }
        Ok(rows)
    }
    pub fn all(&self) -> Result<Vec<(Revocation, Option<String>)>, String> {
        self.root()?;
        self.cache
            .lock()
            .map(|rows| rows.clone())
            .map_err(|_| "Índice de bloqueios indisponível.".into())
    }
    pub fn refresh(&self) -> Result<(), String> {
        let result = self
            .root()
            .and_then(|root| self.scan(&root))
            .and_then(|rows| {
                *self
                    .cache
                    .lock()
                    .map_err(|_| "Índice de bloqueios indisponível.")? = rows;
                Ok(())
            });
        if result.is_err() {
            self.fault.store(true, Ordering::SeqCst);
        }
        result
    }
    pub fn record(&self, origin: &str, request: &Request, intention: &str) -> Result<(), String> {
        let result = (|| {
            let root = self.root()?;
            self.scan(&root)?;
            let record = Revocation {
                version: 1,
                origin: origin.into(),
                request: request.clone(),
                intention: intention.into(),
            };
            let name = format!("{}.intent", key(origin, request));
            write(&root, &name, &record)?;
            let saved: Revocation = read(&root.join(name))?;
            if !same(&record, &saved) {
                return Err("Bloqueio conflitante; acesso negado.".into());
            }
            self.refresh()?;
            Ok(())
        })();
        if result.is_err() {
            self.fault.store(true, Ordering::SeqCst);
        }
        result
    }
    pub fn confirm(&self, record: &Revocation, resolution: &str) -> Result<(), String> {
        let result = (|| {
            let root = self.root()?;
            let digest = key(&record.origin, &record.request);
            let saved: Revocation = read(&root.join(format!("{digest}.intent")))?;
            if !same(record, &saved) {
                return Err("Confirmação não corresponde ao bloqueio.".into());
            }
            write(
                &root,
                &format!("{digest}.ack"),
                &Confirmation {
                    key: digest.clone(),
                    resolution: resolution.into(),
                },
            )?;
            let saved: Confirmation = read(&root.join(format!("{digest}.ack")))?;
            if saved.key != digest {
                return Err("Falha ao confirmar persistência da revogação.".into());
            }
            self.refresh()?;
            Ok(())
        })();
        if result.is_err() {
            self.fault.store(true, Ordering::SeqCst);
        }
        result
    }
    pub fn ensure_clear(
        &self,
        origin: &str,
        device: &str,
        request_id: Option<&str>,
    ) -> Result<(), String> {
        self.root()?;
        let rows = self
            .cache
            .lock()
            .map_err(|_| "Índice de bloqueios indisponível.")?;
        for (record, ack) in rows.iter() {
            if record.origin == origin && record.request.device_id == device {
                if request_id == Some(record.request.id.as_str()) {
                    return Err(
                        "Pedido encerrado localmente e persistido; é necessário outro pedido."
                            .into(),
                    );
                }
                if ack.is_none() {
                    return Err(
                        "Revogação offline pendente. Reconcilie com a API antes de reconectar."
                            .into(),
                    );
                }
            }
        }
        Ok(())
    }
}
