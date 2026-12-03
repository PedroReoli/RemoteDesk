use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    env, fs,
    path::{Path, PathBuf},
};

const BLOCKED_SHELL_EXES: &[&str] = &[
    "cmd.exe",
    "powershell.exe",
    "pwsh.exe",
    "wscript.exe",
    "cscript.exe",
    "mshta.exe",
    "rundll32.exe",
    "regsvr32.exe",
];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustomAppEntry {
    pub id: String,
    pub label: String,
    pub exe_name: String,
    pub exe_path: String,
    pub authorized: bool,
}

fn catalog_path() -> PathBuf {
    env::var_os("LOCALAPPDATA")
        .map(|d| PathBuf::from(d).join("Domus RemoteDesk").join("mcp-custom-apps.json"))
        .unwrap_or_else(|| PathBuf::from("mcp-custom-apps.json"))
}

pub fn sanitize_app_id(raw: &str) -> String {
    let mut out = String::new();
    for ch in raw.trim().to_ascii_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
        } else if (ch == ' ' || ch == '-' || ch == '_') && !out.ends_with('_') && !out.is_empty() {
            out.push('_');
        }
        if out.len() >= 36 {
            break;
        }
    }
    out.trim_matches('_').to_owned()
}

pub fn load_custom_apps() -> Vec<CustomAppEntry> {
    let path = catalog_path();
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<CustomAppEntry>>(&raw).unwrap_or_default()
}

pub fn save_custom_apps(apps: &[CustomAppEntry]) -> Result<(), String> {
    let path = catalog_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| "Falha ao criar diretório de aplicativos.")?;
    }
    let body = serde_json::to_string_pretty(apps)
        .map_err(|_| "Falha ao serializar catálogo de aplicativos.")?;
    fs::write(path, body).map_err(|_| "Falha ao salvar catálogo de aplicativos.".to_owned())
}

pub fn add_custom_app(label: &str, exe_path: &str) -> Result<CustomAppEntry, String> {
    let clean_path = exe_path.trim();
    let path = Path::new(clean_path);
    if !path.is_file() {
        return Err("Executável selecionado não encontrado.".to_owned());
    }
    let exe_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "Nome do executável inválido.".to_owned())?
        .to_owned();
    let lower_exe = exe_name.to_ascii_lowercase();
    if !lower_exe.ends_with(".exe") {
        return Err("Selecione um arquivo .exe válido.".to_owned());
    }
    if BLOCKED_SHELL_EXES.contains(&lower_exe.as_str()) {
        return Err("Interpretadores de script/shell não são permitidos no catálogo.".to_owned());
    }
    let clean_label = if label.trim().is_empty() {
        path.file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Aplicativo")
            .to_owned()
    } else {
        label.trim().chars().filter(|c| !c.is_control()).take(60).collect()
    };
    let id = sanitize_app_id(&clean_label);
    if id.len() < 2 {
        return Err("Nome de aplicativo inválido.".to_owned());
    }

    let mut apps = load_custom_apps();
    let entry = CustomAppEntry {
        id: id.clone(),
        label: clean_label,
        exe_name,
        exe_path: clean_path.to_owned(),
        authorized: true,
    };
    if let Some(existing) = apps.iter_mut().find(|a| a.id == id) {
        *existing = entry.clone();
    } else {
        apps.push(entry.clone());
    }
    save_custom_apps(&apps)?;
    Ok(entry)
}

pub fn remove_custom_app(id: &str) -> Result<(), String> {
    let mut apps = load_custom_apps();
    apps.retain(|a| a.id != id);
    save_custom_apps(&apps)
}

pub fn toggle_custom_app(id: &str, authorized: bool) -> Result<(), String> {
    let mut apps = load_custom_apps();
    let item = apps
        .iter_mut()
        .find(|a| a.id == id)
        .ok_or_else(|| "Aplicativo personalizado não encontrado.".to_owned())?;
    item.authorized = authorized;
    save_custom_apps(&apps)
}

pub fn resolve_custom_app(app_id: &str) -> Option<(String, String, String)> {
    let apps = load_custom_apps();
    let app = apps
        .into_iter()
        .find(|a| a.id.eq_ignore_ascii_case(app_id) && a.authorized)?;
    if Path::new(&app.exe_path).is_file() {
        Some((app.label, app.exe_name, app.exe_path))
    } else {
        None
    }
}

pub fn list_custom_apps_json() -> Vec<Value> {
    load_custom_apps()
        .into_iter()
        .map(|app| {
            let installed = Path::new(&app.exe_path).is_file();
            json!({
                "appId": app.id,
                "label": app.label,
                "executable": app.exe_name,
                "exePath": app.exe_path,
                "installed": installed,
                "authorized": app.authorized,
                "custom": true
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_shell_runners_and_sanitizes_ids() {
        assert_eq!(sanitize_app_id("OpenBot Desktop"), "openbot_desktop");
        assert!(add_custom_app("Shell", r"C:\Windows\System32\cmd.exe").is_err());
    }
}
