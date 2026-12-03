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

fn scan_exe_dir(dir: &Path, depth: usize, out: &mut Vec<(String, String, String)>) {
    if depth == 0 || out.len() >= 120 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return; };
    for entry in entries.flatten() {
        if out.len() >= 120 {
            break;
        }
        let path = entry.path();
        if path.is_dir() {
            let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");
            if !matches!(name, "Common Files" | "WindowsApps" | "Uninstall Information") {
                scan_exe_dir(&path, depth - 1, out);
            }
        } else if path.extension().and_then(|s| s.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("exe")) {
            let exe_name = path.file_name().and_then(|s| s.to_str()).unwrap_or("").to_owned();
            let lower = exe_name.to_ascii_lowercase();
            if BLOCKED_SHELL_EXES.contains(&lower.as_str())
                || lower.starts_with("unins")
                || lower == "update.exe"
                || lower.contains("setup")
            {
                continue;
            }
            let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_owned();
            if stem.len() >= 2 {
                out.push((stem, exe_name, path.to_string_lossy().into_owned()));
            }
        }
    }
}

fn scan_start_menu_lnks(dir: &Path, depth: usize, out: &mut Vec<(String, PathBuf)>) {
    if depth == 0 || out.len() >= 120 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return; };
    for entry in entries.flatten() {
        if out.len() >= 120 {
            break;
        }
        let path = entry.path();
        if path.is_dir() {
            scan_start_menu_lnks(&path, depth - 1, out);
        } else if path.extension().and_then(|s| s.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("lnk")) {
            let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_owned();
            if !stem.to_ascii_lowercase().contains("uninstall") && stem.len() >= 2 {
                out.push((stem, path));
            }
        }
    }
}

#[cfg(windows)]
fn resolve_lnk_target(lnk_path: &Path) -> Option<String> {
    let mut cmd = std::process::Command::new("powershell.exe");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        "param($p) (New-Object -ComObject WScript.Shell).CreateShortcut($p).TargetPath",
        "-p",
        &lnk_path.to_string_lossy(),
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok()?;
    let target = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    let lower = Path::new(&target).file_name().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
    if target.to_ascii_lowercase().ends_with(".exe")
        && Path::new(&target).is_file()
        && !BLOCKED_SHELL_EXES.contains(&lower.as_str())
    {
        Some(target)
    } else {
        None
    }
}

pub fn discover_installed_apps_json() -> Vec<Value> {
    let mut exes = Vec::new();
    for var in ["LocalAppData", "ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(base) = env::var_os(var) {
            let p = PathBuf::from(base);
            let target = if var == "LocalAppData" { p.join("Programs") } else { p };
            scan_exe_dir(&target, 2, &mut exes);
        }
    }
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for (stem, exe_name, exe_path) in exes {
        let id = sanitize_app_id(&stem);
        if id.len() >= 2 && seen.insert(id.clone()) {
            out.push(json!({
                "appId": id,
                "label": stem,
                "executable": exe_name,
                "exePath": exe_path,
                "installed": true,
                "authorized": true,
                "discovered": true
            }));
        }
    }
    out
}

pub fn resolve_discovered_app(app_id: &str) -> Option<(String, String, String)> {
    let needle = sanitize_app_id(app_id);
    if needle.len() < 2 {
        return None;
    }
    let mut exes = Vec::new();
    for var in ["LocalAppData", "ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(base) = env::var_os(var) {
            let p = PathBuf::from(base);
            let target = if var == "LocalAppData" { p.join("Programs") } else { p };
            scan_exe_dir(&target, 3, &mut exes);
        }
    }
    if let Some((stem, exe_name, exe_path)) = exes.into_iter().find(|(stem, exe, _)| {
        let sid = sanitize_app_id(stem);
        let eid = sanitize_app_id(exe.trim_end_matches(".exe"));
        sid == needle || eid == needle || sid.contains(&needle)
    }) {
        return Some((stem, exe_name, exe_path));
    }
    #[cfg(windows)]
    {
        let mut lnks = Vec::new();
        for var in ["APPDATA", "ProgramData"] {
            if let Some(base) = env::var_os(var) {
                scan_start_menu_lnks(&PathBuf::from(base).join("Microsoft\\Windows\\Start Menu\\Programs"), 3, &mut lnks);
            }
        }
        for (stem, lnk) in lnks {
            let sid = sanitize_app_id(&stem);
            if sid == needle || sid.contains(&needle) {
                if let Some(target) = resolve_lnk_target(&lnk) {
                    let exe_name = Path::new(&target).file_name().and_then(|s| s.to_str()).unwrap_or("app.exe").to_owned();
                    return Some((stem, exe_name, target));
                }
            }
        }
    }
    None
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
