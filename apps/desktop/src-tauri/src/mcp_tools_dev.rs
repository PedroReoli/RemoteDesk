use serde::Deserialize;
use serde_json::{json, Value};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::process::Command;

const DEV_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_DEV_OUTPUT: usize = 24 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusArgs {
    pub workspace_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunProjectArgs {
    pub workspace_id: Option<String>,
    pub runner: String,
}

async fn run_in_workspace(workspace_dir: &Path, program: &str, args: &[&str]) -> Result<Value, String> {
    let mut cmd = Command::new(program);
    cmd.current_dir(workspace_dir)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);

    let child = cmd
        .spawn()
        .map_err(|_| format!("Não foi possível executar '{program}' no workspace."))?;
    let output = tokio::time::timeout(DEV_TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| "Comando excedeu o tempo limite de 60 segundos.".to_owned())?
        .map_err(|_| "Falha ao aguardar conclusão do comando.".to_owned())?;

    let stdout: String = String::from_utf8_lossy(&output.stdout)
        .chars()
        .take(MAX_DEV_OUTPUT)
        .collect();
    let stderr: String = String::from_utf8_lossy(&output.stderr)
        .chars()
        .take(MAX_DEV_OUTPUT / 2)
        .collect();

    Ok(json!({
        "success": output.status.success(),
        "exitCode": output.status.code(),
        "stdout": stdout.trim(),
        "stderr": stderr.trim()
    }))
}

pub async fn git_status(workspace_dir: &Path) -> Result<Value, String> {
    if !workspace_dir.join(".git").exists() {
        return Err("O workspace selecionado não é um repositório Git.".to_owned());
    }
    let res = run_in_workspace(workspace_dir, "git.exe", &["status", "--porcelain=v1", "-b"]).await?;
    Ok(res)
}

pub async fn run_tests(workspace_dir: &Path, runner: &str) -> Result<Value, String> {
    match runner.trim() {
        "pnpm_test" => run_in_workspace(workspace_dir, "pnpm.cmd", &["test"]).await,
        "pnpm_typecheck" => run_in_workspace(workspace_dir, "pnpm.cmd", &["typecheck"]).await,
        "npm_test" => run_in_workspace(workspace_dir, "npm.cmd", &["test"]).await,
        "cargo_test" => run_in_workspace(workspace_dir, "cargo.exe", &["test", "--locked"]).await,
        _ => Err("Runner inválido. Use: pnpm_test, pnpm_typecheck, npm_test ou cargo_test.".to_owned()),
    }
}

pub async fn run_build(workspace_dir: &Path, runner: &str) -> Result<Value, String> {
    match runner.trim() {
        "pnpm_build" => run_in_workspace(workspace_dir, "pnpm.cmd", &["build"]).await,
        "npm_build" => run_in_workspace(workspace_dir, "npm.cmd", &["run", "build"]).await,
        "cargo_build" => run_in_workspace(workspace_dir, "cargo.exe", &["build", "--locked"]).await,
        _ => Err("Runner inválido. Use: pnpm_build, npm_build ou cargo_build.".to_owned()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn rejects_unknown_test_and_build_runners() {
        let dir = tempfile::tempdir().unwrap();
        assert!(run_tests(dir.path(), "bash -c evil").await.is_err());
        assert!(run_build(dir.path(), "powershell").await.is_err());
    }
}
