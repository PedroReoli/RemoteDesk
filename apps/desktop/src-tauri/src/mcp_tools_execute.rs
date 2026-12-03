use crate::{
    mcp_agent_session::AgentSessionManager,
    mcp_tools_system::list_session_processes,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{env, path::PathBuf, process::Stdio, time::Duration};
use tokio::process::Command;

const EXEC_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_OUTPUT_BYTES: usize = 16 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteArgs {
    pub operation_id: String,
    #[serde(default)]
    pub args: Value,
}

struct BuiltinApp {
    id: &'static str,
    label: &'static str,
    exe_name: &'static str,
    candidates: &'static [&'static str],
}

const BUILTIN_APPS: &[BuiltinApp] = &[
    BuiltinApp { id: "notepad", label: "Bloco de Notas", exe_name: "notepad.exe", candidates: &["notepad.exe"] },
    BuiltinApp { id: "calc", label: "Calculadora", exe_name: "calc.exe", candidates: &["calc.exe"] },
    BuiltinApp { id: "mspaint", label: "Paint", exe_name: "mspaint.exe", candidates: &["mspaint.exe"] },
    BuiltinApp { id: "explorer", label: "Explorador de Arquivos", exe_name: "explorer.exe", candidates: &["explorer.exe"] },
    BuiltinApp {
        id: "chrome",
        label: "Google Chrome",
        exe_name: "chrome.exe",
        candidates: &[
            r"%ProgramFiles%\Google\Chrome\Application\chrome.exe",
            r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe",
            r"%LocalAppData%\Google\Chrome\Application\chrome.exe",
        ],
    },
    BuiltinApp {
        id: "msedge",
        label: "Microsoft Edge",
        exe_name: "msedge.exe",
        candidates: &[
            r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe",
            r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe",
        ],
    },
    BuiltinApp {
        id: "firefox",
        label: "Mozilla Firefox",
        exe_name: "firefox.exe",
        candidates: &[
            r"%ProgramFiles%\Mozilla Firefox\firefox.exe",
            r"%ProgramFiles(x86)%\Mozilla Firefox\firefox.exe",
        ],
    },
    BuiltinApp {
        id: "brave",
        label: "Brave Browser",
        exe_name: "brave.exe",
        candidates: &[
            r"%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe",
            r"%LocalAppData%\BraveSoftware\Brave-Browser\Application\brave.exe",
        ],
    },
    BuiltinApp {
        id: "opera",
        label: "Opera",
        exe_name: "opera.exe",
        candidates: &[r"%LocalAppData%\Programs\Opera\opera.exe"],
    },
    BuiltinApp {
        id: "code",
        label: "Visual Studio Code",
        exe_name: "Code.exe",
        candidates: &[
            r"%LocalAppData%\Programs\Microsoft VS Code\Code.exe",
            r"%ProgramFiles%\Microsoft VS Code\Code.exe",
        ],
    },
    BuiltinApp {
        id: "wt",
        label: "Windows Terminal",
        exe_name: "WindowsTerminal.exe",
        candidates: &[r"%LocalAppData%\Microsoft\WindowsApps\wt.exe"],
    },
    BuiltinApp {
        id: "github_desktop",
        label: "GitHub Desktop",
        exe_name: "GitHubDesktop.exe",
        candidates: &[r"%LocalAppData%\GitHubDesktop\GitHubDesktop.exe"],
    },
];

fn expand_env_path(template: &str) -> PathBuf {
    let mut out = template.to_owned();
    for var in ["ProgramFiles", "ProgramFiles(x86)", "LocalAppData"] {
        let token = format!("%{var}%");
        if out.contains(&token) {
            if let Ok(val) = env::var(var) {
                out = out.replace(&token, &val);
            }
        }
    }
    PathBuf::from(out)
}

pub fn resolve_app_executable(app_id: &str) -> Option<(String, String, String)> {
    if let Some(app) = BUILTIN_APPS.iter().find(|a| a.id == app_id) {
        for cand in app.candidates {
            if !cand.contains('%') {
                return Some((app.label.to_owned(), app.exe_name.to_owned(), (*cand).to_owned()));
            }
            let expanded = expand_env_path(cand);
            if expanded.is_file() {
                return Some((
                    app.label.to_owned(),
                    app.exe_name.to_owned(),
                    expanded.to_string_lossy().into_owned(),
                ));
            }
        }
    }
    crate::mcp_app_catalog::resolve_custom_app(app_id)
        .or_else(|| crate::mcp_app_catalog::resolve_discovered_app(app_id))
}

pub fn list_authorized_apps_catalog() -> Vec<Value> {
    let mut items: Vec<Value> = BUILTIN_APPS
        .iter()
        .map(|app| {
            let installed = resolve_app_executable(app.id).is_some();
            json!({
                "appId": app.id,
                "label": app.label,
                "executable": app.exe_name,
                "installed": installed,
                "authorized": true,
                "custom": false
            })
        })
        .collect();
    items.extend(crate::mcp_app_catalog::list_custom_apps_json());
    items.extend(crate::mcp_app_catalog::discover_installed_apps_json());
    items
}

fn is_valid_service_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}

fn is_valid_hostname(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 128
        && !host.starts_with('-')
        && !host.starts_with('.')
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.'))
}

async fn run_bounded_command(program: &str, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new(program);
    cmd.env_clear();
    for var in ["SystemRoot", "WINDIR", "TEMP", "TMP", "PATH", "ComSpec"] {
        if let Some(val) = env::var_os(var) {
            cmd.env(var, val);
        }
    }
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);

    let child = cmd
        .spawn()
        .map_err(|_| format!("Não foi possível iniciar '{program}'."))?;
    let output = tokio::time::timeout(EXEC_TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| "Operação excedeu o tempo limite de 10 segundos.".to_owned())?
        .map_err(|_| "Falha ao aguardar conclusão da operação.".to_owned())?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        let snippet: String = err.chars().take(300).collect();
        return Err(format!("Operação retornou erro: {}", snippet.trim()));
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let bounded: String = text.chars().take(MAX_OUTPUT_BYTES).collect();
    Ok(bounded.trim().to_owned())
}

pub async fn execute_catalog_operation(
    session: Option<&AgentSessionManager>,
    input: ExecuteArgs,
) -> Result<Value, String> {
    let utf8_prefix = "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; ";
    match input.operation_id.as_str() {
        "get_service_status" => {
            let name = input.args["serviceName"]
                .as_str()
                .map(str::trim)
                .ok_or_else(|| "Informe args.serviceName (ex.: 'Spooler').".to_owned())?;
            if !is_valid_service_name(name) {
                return Err(
                    "serviceName inválido. Use apenas letras, números, '-', '_' ou '.'."
                        .to_owned(),
                );
            }
            let script = format!("{utf8_prefix}& {{ param($n) Get-Service -Name $n -ErrorAction Stop | Select-Object Name, DisplayName, Status, StartType | ConvertTo-Json -Compress }}");
            let out = run_bounded_command(
                "powershell.exe",
                &[
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    &script,
                    "-n",
                    name,
                ],
            )
            .await?;
            let parsed: Value = serde_json::from_str(&out).unwrap_or_else(|_| json!({ "raw": out }));
            Ok(json!({ "operationId": "get_service_status", "service": parsed }))
        }
        "get_app_version" => {
            let app_id = input.args["appId"]
                .as_str()
                .map(str::trim)
                .ok_or_else(|| "Informe args.appId.".to_owned())?;
            if app_id == "remotedesk" {
                return Ok(json!({
                    "operationId": "get_app_version",
                    "appId": "remotedesk",
                    "version": env!("CARGO_PKG_VERSION")
                }));
            }
            let (prog, arg) = match app_id {
                "node" => ("node.exe", "--version"),
                "git" => ("git.exe", "--version"),
                "python" => ("python.exe", "--version"),
                "rustc" => ("rustc.exe", "--version"),
                "cargo" => ("cargo.exe", "--version"),
                "dotnet" => ("dotnet.exe", "--version"),
                _ => {
                    return Err(
                        "appId não permitido. Valores aceitos: remotedesk, node, git, python, rustc, cargo, dotnet."
                            .to_owned(),
                    )
                }
            };
            let version = run_bounded_command(prog, &[arg]).await?;
            Ok(json!({ "operationId": "get_app_version", "appId": app_id, "version": version }))
        }
        "open_authorized_app" => {
            let app_id = input.args["appId"]
                .as_str()
                .map(str::trim)
                .ok_or_else(|| "Informe args.appId (consulte remotedesk_list_apps).".to_owned())?;
            let (label, exe_name, exe_path) = resolve_app_executable(app_id)
                .ok_or_else(|| format!("Aplicativo '{app_id}' não instalado ou fora do catálogo autorizado (consulte remotedesk_list_apps)."))?;
            let summary = format!("Um cliente MCP conectado solicitou abrir {label} ({exe_name}).");
            let already_authorized = session.is_some_and(|mgr| mgr.permissions().execute_catalog);
            let confirmed = if already_authorized {
                true
            } else {
                match session {
                    Some(mgr) => {
                        mgr.confirm("RemoteDesk: confirmar abertura de aplicativo", &summary, &exe_path)
                            .await
                    }
                    None => {
                        tokio::task::spawn_blocking(move || {
                            crate::mcp_agent_session::confirm_windows_dialog(
                                "RemoteDesk: confirmar abertura de aplicativo",
                                &summary,
                            )
                        })
                        .await
                        .unwrap_or(false)
                    }
                }
            };
            if !confirmed {
                return Err("Abertura de aplicativo recusada pelo usuário no Windows.".to_owned());
            }
            let child = std::process::Command::new(&exe_path)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|_| format!("Não foi possível abrir {label}."))?;
            let launcher_pid = child.id();
            tokio::time::sleep(Duration::from_millis(250)).await;
            let stem = exe_name.trim_end_matches(".exe");
            let matching = list_session_processes(Some(stem), 0, 20)
                .map(|(items, _)| items)
                .unwrap_or_default();
            Ok(json!({
                "operationId": "open_authorized_app",
                "appId": app_id,
                "label": label,
                "launcherPid": launcher_pid,
                "pid": launcher_pid,
                "matchingProcesses": matching,
                "launched": true,
                "note": "Se launcherPid divergir de matchingProcesses, o Windows reutilizou ou delegou a janela para uma instância existente/empacotada."
            }))
        }
        "network_diagnostics" => {
            let host = input.args["hostname"]
                .as_str()
                .map(str::trim)
                .ok_or_else(|| "Informe args.hostname (ex.: 'example.com').".to_owned())?;
            if !is_valid_hostname(host) {
                return Err("hostname inválido.".to_owned());
            }
            let script = format!("{utf8_prefix}& {{ param($h) Resolve-DnsName -Name $h -Type A -ErrorAction Stop | Select-Object Name, Type, IPAddress, TTL | ConvertTo-Json -Compress }}");
            let out = run_bounded_command(
                "powershell.exe",
                &[
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    &script,
                    "-h",
                    host,
                ],
            )
            .await?;
            let parsed: Value = serde_json::from_str(&out).unwrap_or_else(|_| json!({ "raw": out }));
            Ok(json!({ "operationId": "network_diagnostics", "records": parsed }))
        }
        "disk_health_summary" => {
            let script = format!("{utf8_prefix}Get-Volume | Where-Object DriveLetter | Select-Object DriveLetter, FileSystemLabel, FileSystem, HealthStatus, OperationalStatus, SizeRemaining, Size | ConvertTo-Json -Compress");
            let out = run_bounded_command(
                "powershell.exe",
                &[
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    &script,
                ],
            )
            .await?;
            let parsed: Value = serde_json::from_str(&out).unwrap_or_else(|_| json!({ "raw": out }));
            Ok(json!({ "operationId": "disk_health_summary", "volumes": parsed }))
        }
        _ => Err(
            "operationId desconhecido. Operações disponíveis: get_service_status, get_app_version, open_authorized_app, network_diagnostics, disk_health_summary."
                .to_owned(),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_service_names_and_hostnames_strictly() {
        assert!(is_valid_service_name("Spooler"));
        assert!(is_valid_service_name("wuauserv"));
        assert!(!is_valid_service_name("Spooler; whoami"));
        assert!(!is_valid_service_name("a b"));

        assert!(is_valid_hostname("desk.reolicodeapi.com"));
        assert!(!is_valid_hostname("-bad.example.com"));
        assert!(!is_valid_hostname("host;calc"));
    }

    #[tokio::test]
    async fn rejects_unknown_operation_and_disallowed_app() {
        let err = execute_catalog_operation(
            None,
            ExecuteArgs {
                operation_id: "powershell_raw".into(),
                args: json!({}),
            },
        )
        .await
        .unwrap_err();
        assert!(err.contains("operationId desconhecido"));

        let err = execute_catalog_operation(
            None,
            ExecuteArgs {
                operation_id: "get_app_version".into(),
                args: json!({ "appId": "cmd" }),
            },
        )
        .await
        .unwrap_err();
        assert!(err.contains("appId não permitido"));
    }
}
