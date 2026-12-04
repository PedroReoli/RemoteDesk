use serde::Deserialize;
use serde_json::{json, Value};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncRead, AsyncReadExt},
    process::Command,
};

const DEV_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_DEV_OUTPUT: usize = 24 * 1024;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusArgs {
    pub workspace_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GitHistoryArgs {
    pub workspace_id: Option<String>,
    #[serde(default)]
    pub limit: Option<u8>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GitDiffSummaryArgs {
    pub workspace_id: Option<String>,
    #[serde(default)]
    pub staged: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunProjectArgs {
    pub workspace_id: Option<String>,
    pub runner: String,
}

async fn run_in_workspace(
    workspace_dir: &Path,
    program: &str,
    args: &[&str],
) -> Result<Value, String> {
    let mut cmd = Command::new(program);
    cmd.current_dir(workspace_dir)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|_| format!("Não foi possível executar '{program}' no workspace."))?;
    let stdout = child
        .stdout
        .take()
        .ok_or("Saída do processo indisponível.")?;
    let stderr = child
        .stderr
        .take()
        .ok_or("Saída de erro do processo indisponível.")?;
    let (status, (stdout, stdout_truncated), (stderr, stderr_truncated)) =
        tokio::time::timeout(DEV_TIMEOUT, async {
            tokio::try_join!(
                child.wait(),
                read_bounded(stdout, MAX_DEV_OUTPUT),
                read_bounded(stderr, MAX_DEV_OUTPUT / 2)
            )
        })
        .await
        .map_err(|_| "Comando excedeu o tempo limite de 60 segundos.".to_owned())?
        .map_err(|_| "Falha ao aguardar conclusão do comando.".to_owned())?;

    Ok(json!({
        "success": status.success(),
        "exitCode": status.code(),
        "stdout": String::from_utf8_lossy(&stdout).trim(),
        "stderr": String::from_utf8_lossy(&stderr).trim(),
        "truncated": stdout_truncated || stderr_truncated
    }))
}

async fn read_bounded(
    mut stream: impl AsyncRead + Unpin,
    limit: usize,
) -> std::io::Result<(Vec<u8>, bool)> {
    let mut output = Vec::new();
    let mut truncated = false;
    let mut buffer = [0_u8; 4096];
    loop {
        let read = stream.read(&mut buffer).await?;
        if read == 0 {
            return Ok((output, truncated));
        }
        let keep = read.min(limit.saturating_sub(output.len()));
        output.extend_from_slice(&buffer[..keep]);
        truncated |= keep < read;
    }
}

pub async fn git_status(workspace_dir: &Path) -> Result<Value, String> {
    if !workspace_dir.join(".git").exists() {
        return Err("O workspace selecionado não é um repositório Git.".to_owned());
    }
    let res = run_in_workspace(
        workspace_dir,
        "git.exe",
        &["status", "--porcelain=v1", "-b"],
    )
    .await?;
    Ok(res)
}

pub async fn git_history(workspace_dir: &Path, limit: Option<u8>) -> Result<Value, String> {
    let limit = limit.unwrap_or(10);
    if !(1..=30).contains(&limit) {
        return Err("O limite precisa estar entre 1 e 30 commits.".to_owned());
    }
    read_git(
        workspace_dir,
        &[
            "log",
            "-n",
            &limit.to_string(),
            "--format=%h%x09%cs%x09%s",
            "--",
        ],
    )
    .await
}

pub async fn git_diff_summary(workspace_dir: &Path, staged: bool) -> Result<Value, String> {
    let mut args = vec![
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "--ignore-submodules=all",
        "--no-renames",
        "--numstat",
    ];
    if staged {
        args.push("--cached");
    }
    args.push("--");
    read_git(workspace_dir, &args).await
}

async fn read_git(workspace_dir: &Path, args: &[&str]) -> Result<Value, String> {
    let dot_git = workspace_dir.join(".git");
    let metadata = std::fs::symlink_metadata(&dot_git)
        .map_err(|_| "Selecione a pasta raiz de um repositório Git autorizado.")?;
    #[cfg(windows)]
    let reparse = {
        use std::os::windows::fs::MetadataExt;
        metadata.file_attributes() & 0x400 != 0
    };
    #[cfg(not(windows))]
    let reparse = metadata.file_type().is_symlink();
    if !metadata.is_dir() || reparse {
        return Err(
            "As ferramentas de leitura exigem um diretório .git local nesta pasta.".to_owned(),
        );
    }
    let mut command = vec![
        "--no-pager",
        "--no-optional-locks",
        "--git-dir=.git",
        "--work-tree=.",
        "-c",
        "core.fsmonitor=false",
    ];
    command.extend_from_slice(args);
    let path = std::env::var_os("PATH").ok_or("Git não está disponível no PATH do aplicativo.")?;
    let git = std::env::split_paths(&path)
        .filter(|dir| dir.is_absolute() && !dir.starts_with(workspace_dir))
        .map(|dir| dir.join("git.exe"))
        .find(|candidate| candidate.is_file())
        .ok_or("Git não está disponível no PATH do aplicativo.")?;
    run_in_workspace(
        workspace_dir,
        git.to_str().ok_or("Caminho do Git inválido.")?,
        &command,
    )
    .await
}

pub async fn run_tests(workspace_dir: &Path, runner: &str) -> Result<Value, String> {
    match runner.trim() {
        "pnpm_test" => run_in_workspace(workspace_dir, "pnpm.cmd", &["test"]).await,
        "pnpm_typecheck" => run_in_workspace(workspace_dir, "pnpm.cmd", &["typecheck"]).await,
        "npm_test" => run_in_workspace(workspace_dir, "npm.cmd", &["test"]).await,
        "cargo_test" => run_in_workspace(workspace_dir, "cargo.exe", &["test", "--locked"]).await,
        _ => Err(
            "Runner inválido. Use: pnpm_test, pnpm_typecheck, npm_test ou cargo_test.".to_owned(),
        ),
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
