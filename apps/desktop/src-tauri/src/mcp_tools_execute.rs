use crate::mcp_agent_session::confirm_windows_dialog;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{env, process::Stdio, time::Duration};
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

pub async fn execute_catalog_operation(input: ExecuteArgs) -> Result<Value, String> {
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
            let out = run_bounded_command(
                "powershell.exe",
                &[
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    "& { param($n) Get-Service -Name $n -ErrorAction Stop | Select-Object Name, DisplayName, Status, StartType | ConvertTo-Json -Compress }",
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
                .ok_or_else(|| "Informe args.appId (notepad, calc, mspaint, explorer).".to_owned())?;
            let (exe, label) = match app_id {
                "notepad" => ("notepad.exe", "Bloco de Notas"),
                "calc" => ("calc.exe", "Calculadora"),
                "mspaint" => ("mspaint.exe", "Paint"),
                "explorer" => ("explorer.exe", "Explorador de Arquivos"),
                _ => {
                    return Err(
                        "Aplicativo não está no catálogo autorizado (notepad, calc, mspaint, explorer)."
                            .to_owned(),
                    )
                }
            };
            let title = "RemoteDesk: confirmar abertura de aplicativo";
            let body = format!(
                "Um cliente MCP conectado solicitou abrir o seguinte aplicativo autorizado:\n\n{label} ({exe})\n\nConfirma a abertura?"
            );
            let confirmed = tokio::task::spawn_blocking(move || confirm_windows_dialog(title, &body))
                .await
                .map_err(|_| "Falha ao exibir confirmação no Windows.".to_owned())?;
            if !confirmed {
                return Err("Abertura de aplicativo recusada pelo usuário no Windows.".to_owned());
            }
            let child = std::process::Command::new(exe)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|_| format!("Não foi possível abrir {label}."))?;
            Ok(json!({
                "operationId": "open_authorized_app",
                "appId": app_id,
                "pid": child.id(),
                "launched": true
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
            let out = run_bounded_command(
                "powershell.exe",
                &[
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    "& { param($h) Resolve-DnsName -Name $h -Type A -ErrorAction Stop | Select-Object Name, Type, IPAddress, TTL | ConvertTo-Json -Compress }",
                    "-h",
                    host,
                ],
            )
            .await?;
            let parsed: Value = serde_json::from_str(&out).unwrap_or_else(|_| json!({ "raw": out }));
            Ok(json!({ "operationId": "network_diagnostics", "records": parsed }))
        }
        "disk_health_summary" => {
            let out = run_bounded_command(
                "powershell.exe",
                &[
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-Command",
                    "Get-Volume | Where-Object DriveLetter | Select-Object DriveLetter, FileSystemLabel, FileSystem, HealthStatus, OperationalStatus, SizeRemaining, Size | ConvertTo-Json -Compress",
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
        let err = execute_catalog_operation(ExecuteArgs {
            operation_id: "powershell_raw".into(),
            args: json!({}),
        })
        .await
        .unwrap_err();
        assert!(err.contains("operationId desconhecido"));

        let err = execute_catalog_operation(ExecuteArgs {
            operation_id: "get_app_version".into(),
            args: json!({ "appId": "cmd" }),
        })
        .await
        .unwrap_err();
        assert!(err.contains("appId não permitido"));
    }
}
