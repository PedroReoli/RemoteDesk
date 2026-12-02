//! Update metadata and native installation of signed Windows releases.
use reqwest::Url;
use std::time::Duration;

#[cfg(windows)]
pub(crate) mod installer;

const OFFICIAL_ORIGIN: &str = "https://desk.reolicodeapi.com";
const MAX_INSTALLER_BYTES: u64 = 128 * 1024 * 1024;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstallerMetadata {
    version: String,
    available: bool,
    filename: Option<String>,
    size: Option<u64>,
    sha256: Option<String>,
    download_url: Option<String>,
    update_signature: Option<String>,
}

#[derive(serde::Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    latest_version: String,
    update_available: bool,
    filename: Option<String>,
    size: Option<u64>,
    sha256: Option<String>,
    download_url: String,
    can_install: bool,
}

fn update_key() -> Option<&'static str> {
    cfg!(all(windows, target_arch = "x86_64")).then(|| include_str!("../keys/update.pub").trim())
}

fn valid_signature(metadata: &InstallerMetadata) -> Option<&str> {
    metadata.update_signature.as_deref().filter(|signature| {
        (80..=4096).contains(&signature.len())
            && signature
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(&b))
    })
}

fn version_parts(version: &str) -> Option<[u32; 3]> {
    let mut parts = version.strip_prefix('v').unwrap_or(version).split('.');
    let mut parse = || {
        let part = parts.next()?;
        if part.is_empty()
            || (part.len() > 1 && part.starts_with('0'))
            || !part.bytes().all(|byte| byte.is_ascii_digit())
        {
            return None;
        }
        part.parse::<u32>().ok()
    };
    let parsed = [parse()?, parse()?, parse()?];
    parts.next().is_none().then_some(parsed)
}

fn checked_metadata(
    base: &str,
    current_version: &str,
    info: InstallerMetadata,
) -> Result<UpdateCheckResult, String> {
    let canonical = format!("{base}/download");
    let reference = info.download_url.as_deref().unwrap_or("/download");
    let advertised = Url::parse(&canonical)
        .and_then(|url| url.join(reference))
        .map_err(|_| "Endereço do instalador inválido.")?;
    if advertised.as_str() != canonical {
        return Err("O instalador precisa usar /download no servidor configurado.".into());
    }
    let current = version_parts(current_version).ok_or("Versão instalada inválida.")?;
    let latest = version_parts(&info.version).ok_or("Versão do instalador inválida.")?;
    let update_available = info.available && latest > current;
    let can_install = update_available
        && base == OFFICIAL_ORIGIN
        && update_key().is_some()
        && valid_signature(&info).is_some()
        && info
            .size
            .is_some_and(|size| (1..=MAX_INSTALLER_BYTES).contains(&size));
    let sha256 = info
        .sha256
        .filter(|hash| hash.len() == 64 && hash.bytes().all(|byte| byte.is_ascii_hexdigit()));
    if update_available && sha256.is_none() {
        return Err("O servidor não publicou um SHA-256 válido para a atualização.".into());
    }
    Ok(UpdateCheckResult {
        latest_version: info.version,
        update_available,
        filename: info.filename,
        size: info.size.filter(|size| *size > 0),
        sha256,
        download_url: canonical,
        can_install,
    })
}

#[tauri::command]
pub async fn check_for_app_update(api_url: String) -> Result<UpdateCheckResult, String> {
    let base = crate::agent_pairing::origin(&api_url)?;
    checked_metadata(
        &base,
        env!("CARGO_PKG_VERSION"),
        fetch_metadata(&base).await?,
    )
}

async fn fetch_metadata(base: &str) -> Result<InstallerMetadata, String> {
    let res = crate::agent_pairing::client()?
        .get(format!("{base}/download/info"))
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|_| "Não foi possível consultar o servidor de atualizações.")?;
    if !res.status().is_success() {
        return Err(format!(
            "Servidor retornou status HTTP {}",
            res.status().as_u16()
        ));
    }
    crate::agent_pairing::response_limited(res, 16_384)
        .await
        .map_err(|_| "Resposta de atualização inválida.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE: &str = "https://updates.example.invalid";

    fn metadata() -> InstallerMetadata {
        InstallerMetadata {
            version: "0.1.2".into(),
            available: true,
            filename: None,
            size: None,
            sha256: Some("a".repeat(64)),
            download_url: Some("/download".into()),
            update_signature: None,
        }
    }

    #[test]
    fn advertises_only_a_newer_release_with_a_valid_digest() {
        let valid = checked_metadata(BASE, "0.1.1", metadata()).unwrap();
        assert!(valid.update_available);
        assert_eq!(valid.download_url, format!("{BASE}/download"));
        assert!(
            !checked_metadata(BASE, "0.1.3", metadata())
                .unwrap()
                .update_available
        );
        for sha256 in [None, Some("a".repeat(63)), Some("z".repeat(64))] {
            assert!(checked_metadata(
                BASE,
                "0.1.1",
                InstallerMetadata {
                    sha256,
                    ..metadata()
                }
            )
            .is_err());
        }
        for version in ["available", "0.1", "0.1.02", "0.1.2-preview"] {
            assert!(checked_metadata(
                BASE,
                "0.1.1",
                InstallerMetadata {
                    version: version.into(),
                    ..metadata()
                }
            )
            .is_err());
        }
    }

    #[test]
    fn allows_in_app_installation_only_for_signed_official_release_metadata() {
        let signed = || InstallerMetadata {
            size: Some(1_048_576),
            update_signature: Some("Z".repeat(128)),
            ..metadata()
        };
        let available = checked_metadata(OFFICIAL_ORIGIN, "0.1.1", signed()).unwrap();
        assert_eq!(
            available.can_install,
            cfg!(all(windows, target_arch = "x86_64"))
        );
        assert!(
            !checked_metadata(BASE, "0.1.1", signed())
                .unwrap()
                .can_install
        );
        assert!(
            !checked_metadata(OFFICIAL_ORIGIN, "0.1.2", signed())
                .unwrap()
                .can_install
        );
        assert!(
            !checked_metadata(OFFICIAL_ORIGIN, "0.1.1", metadata())
                .unwrap()
                .can_install
        );
    }

    #[test]
    fn binds_the_installer_link_to_the_configured_origin_and_endpoint() {
        for url in [
            "https://other.example.invalid/download",
            "/download?extra=1",
            "/download#extra",
            "/download/latest",
        ] {
            let info = InstallerMetadata {
                download_url: Some(url.into()),
                ..metadata()
            };
            assert!(checked_metadata(BASE, "0.1.1", info).is_err());
        }
    }
}
