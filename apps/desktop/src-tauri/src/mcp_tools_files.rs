use crate::mcp_agent_session::confirm_windows_dialog;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    time::UNIX_EPOCH,
};

const MAX_DIR_PAGE: usize = 200;
const MAX_READ_FILE_BYTES: u64 = 1024 * 1024;
const MAX_READ_CHUNK_BYTES: usize = 64 * 1024;
const MAX_WRITE_BYTES: usize = 128 * 1024;

const ALLOWED_EXTENSIONS: &[&str] = &[
    "txt", "md", "json", "yaml", "yml", "toml", "xml", "csv", "log", "ini", "conf", "cfg", "ts",
    "tsx", "js", "jsx", "mjs", "cjs", "rs", "py", "html", "css", "scss", "sql", "ps1", "bat",
    "cmd", "sh", "svg",
];

const RESERVED_DEVICE_NAMES: &[&str] = &[
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListDirArgs {
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub offset: usize,
    #[serde(default = "default_dir_limit")]
    pub limit: usize,
}

fn default_dir_limit() -> usize {
    50
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFileArgs {
    pub path: String,
    #[serde(default)]
    pub offset: usize,
    #[serde(default = "default_read_limit")]
    pub limit: usize,
}

fn default_read_limit() -> usize {
    32768
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteFileArgs {
    pub path: String,
    pub content: String,
    #[serde(default = "default_write_mode")]
    pub mode: String,
    pub expected_hash: Option<String>,
}

fn default_write_mode() -> String {
    "create".to_owned()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryItem {
    pub name: String,
    pub kind: String,
    pub size: u64,
    pub modified_ms: Option<u64>,
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

#[cfg(windows)]
fn is_reparse_point(path: &Path) -> bool {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        GetFileAttributesW, INVALID_FILE_ATTRIBUTES,
    };
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let attrs = unsafe { GetFileAttributesW(wide.as_ptr()) };
    if attrs == INVALID_FILE_ATTRIBUTES {
        return false;
    }
    (attrs & FILE_ATTRIBUTE_REPARSE_POINT) != 0
}

#[cfg(not(windows))]
fn is_reparse_point(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
}

fn is_blocked_segment(segment: &str) -> bool {
    let lower = segment.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return true;
    }
    let stem = lower.split('.').next().unwrap_or("");
    if RESERVED_DEVICE_NAMES.contains(&stem) {
        return true;
    }
    if lower == ".env"
        || lower.starts_with(".env.")
        || lower.ends_with(".pem")
        || lower.ends_with(".key")
        || lower.ends_with(".pfx")
        || lower.ends_with(".p12")
        || lower.ends_with(".jks")
        || lower.ends_with(".kdbx")
        || lower.ends_with(".ppk")
        || lower.starts_with("id_rsa")
        || lower.starts_with("id_ed25519")
        || lower.starts_with("id_ecdsa")
        || lower.contains("secret")
        || lower.contains("credential")
        || lower.starts_with("dpapi")
        || matches!(
            lower.as_str(),
            ".git" | ".ssh" | ".aws" | ".azure" | ".gnupg" | "sam" | "shadow"
        )
    {
        return true;
    }
    false
}

fn check_allowed_extension(path: &Path) -> Result<(), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .ok_or_else(|| "Arquivo sem extensão permitida.".to_owned())?;
    if !ALLOWED_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!(
            "Tipo de arquivo '.{ext}' não é permitido para leitura/escrita pelo agente."
        ));
    }
    Ok(())
}

pub fn resolve_safe_path(
    authorized_dir: &Path,
    relative: &str,
    allow_root: bool,
    must_exist: bool,
) -> Result<(PathBuf, String), String> {
    if is_reparse_point(authorized_dir)
        || fs::symlink_metadata(authorized_dir)
            .map(|m| m.file_type().is_symlink() || !m.is_dir())
            .unwrap_or(true)
    {
        return Err("Pasta autorizada inválida ou é um link/junction.".to_owned());
    }
    let root = fs::canonicalize(authorized_dir)
        .map_err(|_| "Pasta autorizada não acessível.".to_owned())?;
    let trimmed = relative.trim();
    if trimmed.contains('\0')
        || trimmed.contains(':')
        || trimmed.starts_with('/')
        || trimmed.starts_with('\\')
    {
        return Err("Caminho inválido: use apenas caminho relativo dentro da pasta autorizada.".to_owned());
    }
    if trimmed.is_empty() || trimmed == "." {
        if allow_root {
            return Ok((root, ".".to_owned()));
        }
        return Err("Informe o caminho relativo de um arquivo dentro da pasta autorizada.".to_owned());
    }

    let rel_path = Path::new(trimmed);
    let mut normalized_parts = Vec::new();
    let mut current = root.clone();

    for comp in rel_path.components() {
        match comp {
            Component::CurDir => {}
            Component::Normal(part) => {
                let s = part
                    .to_str()
                    .ok_or_else(|| "Nome de arquivo inválido.".to_owned())?;
                if is_blocked_segment(s) {
                    return Err(format!(
                        "Acesso bloqueado por segurança ao segmento '{s}'."
                    ));
                }
                normalized_parts.push(s.to_owned());
                current.push(part);
                if current.exists() {
                    if is_reparse_point(&current)
                        || fs::symlink_metadata(&current)
                            .map(|m| m.file_type().is_symlink())
                            .unwrap_or(true)
                    {
                        return Err("Acesso bloqueado: junction, symlink ou reparse point detectado.".to_owned());
                    }
                    let canon = fs::canonicalize(&current)
                        .map_err(|_| "Não foi possível resolver o caminho.".to_owned())?;
                    if !canon.starts_with(&root) {
                        return Err("Caminho escapa da pasta autorizada.".to_owned());
                    }
                }
            }
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("Travessia de diretório ou caminho absoluto/UNC não é permitida.".to_owned());
            }
        }
    }

    if normalized_parts.is_empty() {
        if allow_root {
            return Ok((root, ".".to_owned()));
        }
        return Err("Informe um arquivo válido dentro da pasta autorizada.".to_owned());
    }

    if must_exist {
        if !current.exists() || is_reparse_point(&current) {
            return Err("Arquivo ou pasta não encontrado.".to_owned());
        }
        let canon = fs::canonicalize(&current)
            .map_err(|_| "Não foi possível resolver o destino.".to_owned())?;
        if !canon.starts_with(&root) {
            return Err("Destino escapa da pasta autorizada.".to_owned());
        }
        return Ok((canon, normalized_parts.join("/")));
    }

    Ok((current, normalized_parts.join("/")))
}

pub fn list_directory(authorized_dir: &Path, args: ListDirArgs) -> Result<Value, String> {
    let (target, rel_display) = resolve_safe_path(authorized_dir, &args.path, true, true)?;
    if !target.is_dir() {
        return Err("O caminho informado não é uma pasta.".to_owned());
    }
    let mut items = Vec::new();
    let entries = fs::read_dir(&target).map_err(|_| "Falha ao listar a pasta.".to_owned())?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_blocked_segment(&name) {
            continue;
        }
        let path = entry.path();
        if is_reparse_point(&path) {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let kind = if meta.is_dir() { "dir" } else { "file" };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64);
        items.push(DirEntryItem {
            name,
            kind: kind.to_owned(),
            size: if meta.is_file() { meta.len() } else { 0 },
            modified_ms,
        });
    }
    items.sort_by(|a, b| a.kind.cmp(&b.kind).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    let total = items.len();
    let limit = args.limit.clamp(1, MAX_DIR_PAGE);
    let page: Vec<DirEntryItem> = items.into_iter().skip(args.offset).take(limit).collect();
    let has_more = args.offset + page.len() < total;
    Ok(json!({
        "path": rel_display,
        "offset": args.offset,
        "limit": limit,
        "total": total,
        "hasMore": has_more,
        "nextOffset": if has_more { Some(args.offset + page.len()) } else { None },
        "entries": page
    }))
}

pub fn read_file(authorized_dir: &Path, args: ReadFileArgs) -> Result<Value, String> {
    let (target, rel_display) = resolve_safe_path(authorized_dir, &args.path, false, true)?;
    if !target.is_file() {
        return Err("O caminho informado não é um arquivo.".to_owned());
    }
    check_allowed_extension(&target)?;
    let meta = fs::symlink_metadata(&target).map_err(|_| "Falha ao ler metadados.".to_owned())?;
    if meta.len() > MAX_READ_FILE_BYTES {
        return Err(format!(
            "Arquivo excede o limite de {} KiB para leitura pelo agente.",
            MAX_READ_FILE_BYTES / 1024
        ));
    }
    let mut file = fs::File::open(&target).map_err(|_| "Não foi possível abrir o arquivo.".to_owned())?;
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.read_to_end(&mut bytes)
        .map_err(|_| "Falha ao ler o arquivo.".to_owned())?;
    let text = String::from_utf8(bytes.clone())
        .map_err(|_| "O arquivo não é texto UTF-8 válido.".to_owned())?;
    let version_token = sha256_hex(&bytes);
    let total_bytes = bytes.len();
    let start = args.offset.min(total_bytes);
    let limit = args.limit.clamp(1, MAX_READ_CHUNK_BYTES);
    let end = (start + limit).min(total_bytes);
    let slice = String::from_utf8_lossy(&bytes[start..end]).into_owned();
    let _ = text;
    Ok(json!({
        "path": rel_display,
        "offset": start,
        "bytesRead": end - start,
        "totalBytes": total_bytes,
        "hasMore": end < total_bytes,
        "nextOffset": if end < total_bytes { Some(end) } else { None },
        "versionToken": version_token,
        "content": slice
    }))
}

pub async fn write_file(authorized_dir: PathBuf, args: WriteFileArgs) -> Result<Value, String> {
    if args.content.len() > MAX_WRITE_BYTES {
        return Err(format!(
            "Conteúdo excede o limite de {} KiB por gravação.",
            MAX_WRITE_BYTES / 1024
        ));
    }
    let (target, rel_display) = resolve_safe_path(&authorized_dir, &args.path, false, false)?;
    check_allowed_extension(&target)?;

    let parent = target
        .parent()
        .ok_or_else(|| "Pasta pai inválida.".to_owned())?
        .to_path_buf();
    if !parent.exists() || !parent.is_dir() || is_reparse_point(&parent) {
        return Err("Pasta de destino inexistente ou inválida.".to_owned());
    }

    let exists = target.exists();
    let mut old_hash: Option<String> = None;
    if exists {
        if args.mode != "overwrite" {
            return Err("O arquivo já existe. Para sobrescrever, leia-o antes e informe mode='overwrite' e expectedHash.".to_owned());
        }
        let existing_bytes =
            fs::read(&target).map_err(|_| "Não foi possível ler o arquivo existente.".to_owned())?;
        let current_hash = sha256_hex(&existing_bytes);
        if args.expected_hash.as_deref() != Some(current_hash.as_str()) {
            return Err("Conflito de edição concorrente: expectedHash ausente ou divergente. Leia o arquivo novamente com remotedesk_read_file.".to_owned());
        }
        old_hash = Some(current_hash);
        let old_lines = String::from_utf8_lossy(&existing_bytes).lines().count();
        let new_lines = args.content.lines().count();
        let summary = format!(
            "Arquivo: {}\nTamanho atual: {} bytes ({} linhas)\nNovo tamanho: {} bytes ({} linhas)",
            rel_display,
            existing_bytes.len(),
            old_lines,
            args.content.len(),
            new_lines
        );
        let title = "RemoteDesk: confirmar sobrescrita de arquivo";
        let body = format!(
            "Um cliente MCP solicitou sobrescrever um arquivo na pasta autorizada:\n\n{summary}\n\nConfirma a gravação?"
        );
        let confirmed = tokio::task::spawn_blocking(move || confirm_windows_dialog(title, &body))
            .await
            .map_err(|_| "Falha ao abrir confirmação no Windows.".to_owned())?;
        if !confirmed {
            return Err("Sobrescrita recusada pelo usuário no Windows.".to_owned());
        }
    } else if args.mode != "create" && args.mode != "overwrite" {
        return Err("Modo de gravação inválido. Use 'create' ou 'overwrite'.".to_owned());
    }

    // Re-validate after confirmation to prevent TOCTOU.
    let (target_after, _) = resolve_safe_path(&authorized_dir, &args.path, false, false)?;
    if let Some(ref expected) = old_hash {
        let current = fs::read(&target_after)
            .map_err(|_| "Arquivo desapareceu durante a confirmação.".to_owned())?;
        if &sha256_hex(&current) != expected {
            return Err("Edição concorrente detectada após confirmação; gravação abortada.".to_owned());
        }
    }

    let mut temp = tempfile::NamedTempFile::new_in(&parent)
        .map_err(|_| "Não foi possível criar arquivo temporário na pasta autorizada.".to_owned())?;
    temp.write_all(args.content.as_bytes())
        .and_then(|_| temp.flush())
        .map_err(|_| "Falha ao gravar conteúdo temporário.".to_owned())?;
    let new_hash = sha256_hex(args.content.as_bytes());
    if exists {
        temp.persist(&target_after)
            .map_err(|_| "Falha ao substituir o arquivo atomicamente.".to_owned())?;
    } else {
        temp.persist_noclobber(&target_after)
            .map_err(|_| "Arquivo foi criado concorrentemente; gravação abortada.".to_owned())?;
    }

    Ok(json!({
        "path": rel_display,
        "bytesWritten": args.content.len(),
        "versionToken": new_hash,
        "overwritten": exists
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_traversal_secrets_and_devices() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("notes.txt"), "hello").unwrap();
        fs::write(dir.path().join(".env"), "SECRET=1").unwrap();

        assert!(resolve_safe_path(dir.path(), "../outside.txt", false, false).is_err());
        assert!(resolve_safe_path(dir.path(), "C:\\Windows\\win.ini", false, false).is_err());
        assert!(resolve_safe_path(dir.path(), "\\\\server\\share\\x.txt", false, false).is_err());
        assert!(resolve_safe_path(dir.path(), ".env", false, true).is_err());
        assert!(resolve_safe_path(dir.path(), "CON.txt", false, false).is_err());
        assert!(resolve_safe_path(dir.path(), "notes.txt", false, true).is_ok());
    }

    #[test]
    fn read_and_concurrent_write_detection_work() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a.txt"), "v1").unwrap();
        let read = read_file(
            dir.path(),
            ReadFileArgs {
                path: "a.txt".into(),
                offset: 0,
                limit: 1024,
            },
        )
        .unwrap();
        assert_eq!(read["content"], "v1");
        let token = read["versionToken"].as_str().unwrap().to_owned();

        // Wrong expected_hash must fail.
        let rt = tokio::runtime::Runtime::new().unwrap();
        let err = rt
            .block_on(write_file(
                dir.path().to_path_buf(),
                WriteFileArgs {
                    path: "a.txt".into(),
                    content: "v2".into(),
                    mode: "overwrite".into(),
                    expected_hash: Some("0".repeat(64)),
                },
            ))
            .unwrap_err();
        assert!(err.contains("Conflito"));

        // Creating new file succeeds without dialog.
        let created = rt
            .block_on(write_file(
                dir.path().to_path_buf(),
                WriteFileArgs {
                    path: "b.txt".into(),
                    content: "hello".into(),
                    mode: "create".into(),
                    expected_hash: None,
                },
            ))
            .unwrap();
        assert_eq!(created["overwritten"], false);
        assert!(!token.is_empty());
    }
}
