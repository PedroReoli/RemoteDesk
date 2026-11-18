//! In-app update manager: fetches official installer info, downloads installer, verifies SHA-256, and spawns installer.
use reqwest::Url;
use sha2::{Digest, Sha256};
use std::time::Duration;
use tauri::AppHandle;

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub filename: Option<String>,
    pub size: Option<u64>,
    pub sha256: Option<String>,
    pub download_url: String,
}

pub(crate) fn validate_download_url(url_str: &str) -> Result<Url, String> {
    if url_str.len() > 4096 {
        return Err("URL de download excede o tamanho máximo permitido.".into());
    }
    let url = Url::parse(url_str).map_err(|_| "URL de download inválida.")?;
    let is_localhost = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if url.scheme() != "https"
        && !(cfg!(debug_assertions) && url.scheme() == "http" && is_localhost)
    {
        return Err("O download de atualizações exige conexão segura HTTPS.".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("URL de download não pode conter credenciais embutidas.".into());
    }
    Ok(url)
}

pub(crate) fn is_newer_version(current: &str, latest: &str) -> bool {
    if current == latest || latest.is_empty() {
        return false;
    }
    let parse = |v: &str| -> Vec<u32> {
        v.trim_start_matches('v')
            .split('.')
            .filter_map(|s| s.parse::<u32>().ok())
            .collect()
    };
    let c = parse(current);
    let l = parse(latest);
    if c.len() >= 3 && l.len() >= 3 {
        for (c_num, l_num) in c.iter().zip(l.iter()) {
            if l_num > c_num {
                return true;
            }
            if l_num < c_num {
                return false;
            }
        }
        return false;
    }
    current != latest
}

#[tauri::command]
pub async fn check_for_app_update(api_url: String) -> Result<UpdateCheckResult, String> {
    let base = crate::agent_pairing::origin(&api_url)?;
    let client = crate::agent_pairing::client()?;
    let url = format!("{base}/download/info");

    let res = client
        .get(&url)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|e| format!("Falha ao consultar servidor de atualização: {e}"))?;

    if !res.status().is_success() {
        return Err(format!("Servidor retornou status HTTP {}", res.status()));
    }

    let val: serde_json::Value = res
        .json()
        .await
        .map_err(|e| format!("Resposta de atualização inválida: {e}"))?;

    let latest_version = val["version"].as_str().unwrap_or("").to_string();
    let available = val["available"].as_bool().unwrap_or(false);
    let filename = val["filename"].as_str().map(|s| s.to_string());
    let size = val["size"].as_u64();
    let sha256 = val["sha256"].as_str().map(|s| s.to_string());
    let mut download_url = val["downloadUrl"]
        .as_str()
        .unwrap_or("/download")
        .to_string();

    if download_url.starts_with('/') {
        download_url = format!("{base}{download_url}");
    }

    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let update_available = available && is_newer_version(&current_version, &latest_version);

    Ok(UpdateCheckResult {
        current_version,
        latest_version,
        update_available,
        filename,
        size,
        sha256,
        download_url,
    })
}

#[tauri::command]
pub async fn install_app_update(
    app: AppHandle,
    download_url: String,
    expected_sha256: Option<String>,
) -> Result<(), String> {
    let valid_url = validate_download_url(&download_url)?;
    let client = crate::agent_pairing::client()?;

    let mut res = client
        .get(valid_url)
        .timeout(Duration::from_secs(180))
        .send()
        .await
        .map_err(|e| format!("Erro ao iniciar download da atualização: {e}"))?;

    if !res.status().is_success() {
        return Err(format!("Download falhou com status HTTP {}", res.status()));
    }

    let temp_dir = std::env::temp_dir();
    let file_name = format!("Domus-RemoteDesk-Update-{}.exe", std::process::id());
    let target_path = temp_dir.join(&file_name);

    let mut file = tokio::fs::File::create(&target_path)
        .await
        .map_err(|e| format!("Não foi possível criar arquivo temporário: {e}"))?;

    let mut hasher = Sha256::new();
    let mut total_bytes = 0usize;
    const MAX_INSTALLER_BYTES: usize = 200 * 1024 * 1024; // 200 MB

    use tokio::io::AsyncWriteExt;
    while let Some(chunk) = res
        .chunk()
        .await
        .map_err(|e| format!("Erro durante o download do pacote: {e}"))?
    {
        total_bytes += chunk.len();
        if total_bytes > MAX_INSTALLER_BYTES {
            let _ = tokio::fs::remove_file(&target_path).await;
            return Err(
                "O instalador baixado excedeu o tamanho máximo seguro permitido (200MB).".into(),
            );
        }
        hasher.update(&chunk);
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Falha ao gravar executável temporário: {e}"))?;
    }

    file.flush()
        .await
        .map_err(|e| format!("Falha ao concluir gravação do executável: {e}"))?;
    drop(file);

    let computed_hash = format!("{:x}", hasher.finalize());
    if let Some(expected) = expected_sha256 {
        let clean_expected = expected.trim().to_lowercase();
        if !clean_expected.is_empty() && clean_expected != computed_hash {
            let _ = tokio::fs::remove_file(&target_path).await;
            return Err(format!(
                "Falha na validação de integridade do instalador (SHA-256 incorreto). Esperado: {}, Obtido: {}",
                clean_expected, computed_hash
            ));
        }
    }

    #[cfg(windows)]
    {
        std::process::Command::new(&target_path)
            .spawn()
            .map_err(|e| format!("Falha ao executar o instalador atualizado: {e}"))?;
    }

    // Gracefully exit current instance so NSIS installer can replace files
    app.exit(0);

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_newer_version() {
        assert!(is_newer_version("0.1.1", "0.1.2"));
        assert!(is_newer_version("0.1.1", "0.2.0"));
        assert!(is_newer_version("0.1.1", "1.0.0"));
        assert!(!is_newer_version("0.1.1", "0.1.1"));
        assert!(!is_newer_version("0.1.2", "0.1.1"));
        assert!(!is_newer_version("1.0.0", "0.9.9"));
        assert!(!is_newer_version("0.1.1", ""));
    }

    #[test]
    fn test_validate_download_url() {
        assert!(validate_download_url("https://desk.reolicodeapi.com/download").is_ok());
        assert!(validate_download_url("http://insecure.com/download").is_err());
        assert!(validate_download_url("https://user:pass@desk.reolicodeapi.com/download").is_err());
        assert!(validate_download_url("not a url").is_err());
    }
}
