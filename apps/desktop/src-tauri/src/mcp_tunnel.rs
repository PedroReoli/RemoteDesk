use std::{
    env, mem,
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    path::PathBuf,
    process::Stdio,
};
use tokio::process::{Child, Command};
use windows_sys::Win32::System::{
    JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    },
    Threading::CREATE_NO_WINDOW,
};

pub(crate) struct Tunnel {
    pub(crate) id: String,
    task: tokio::task::JoinHandle<()>,
    _job: OwnedHandle,
}

fn safe_id(id: &str) -> bool {
    let Some(suffix) = id.strip_prefix("tunnel_") else {
        return false;
    };
    let valid = |value: &str, len| {
        value.len() == len
            && value
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
    };
    match suffix.split_once('_') {
        Some((namespace, rest)) => valid(namespace, 4) && valid(rest, 32),
        None => valid(suffix, 32),
    }
}

fn client_path() -> Option<PathBuf> {
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        let installed =
            PathBuf::from(local).join("Programs/OpenAI/tunnel-client/tunnel-client-runtime.exe");
        if installed.is_absolute() && installed.is_file() {
            return Some(installed);
        }
    }
    let paths = env::var_os("PATH")?;
    env::split_paths(&paths)
        .filter(|path| path.is_absolute())
        .map(|path| path.join("tunnel-client.exe"))
        .find(|path| path.is_file())
}

fn bind_to_app(child: &Child) -> Option<OwnedHandle> {
    let process = child.raw_handle()?;
    // The unnamed handle is private and closes on application exit, including crashes.
    let raw = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
    if raw.is_null() {
        return None;
    }
    let job = unsafe { OwnedHandle::from_raw_handle(raw) };
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    let ok = unsafe {
        SetInformationJobObject(
            job.as_raw_handle(),
            JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            mem::size_of_val(&limits) as u32,
        ) != 0
            && AssignProcessToJobObject(job.as_raw_handle(), process) != 0
    };
    ok.then_some(job)
}

impl Tunnel {
    pub(crate) fn launch(
        id: &str,
        api_key: &str,
        url: &str,
        pairing_key: &str,
        expires: std::time::Instant,
    ) -> Result<Self, &'static str> {
        if !safe_id(id) {
            return Err("Informe o ID do Secure MCP Tunnel da sua organização.");
        }
        if api_key.is_empty()
            || api_key.len() > 512
            || api_key.bytes().any(|c| !c.is_ascii_graphic())
        {
            return Err("Informe a chave de execução do túnel.");
        }
        let executable =
            client_path().ok_or("Instale o tunnel-client oficial e reabra o RemoteDesk.")?;
        let mut command = Command::new(&executable);
        command.env_clear();
        for name in ["SystemRoot", "WINDIR", "TEMP", "TMP"] {
            if let Some(value) = env::var_os(name) {
                command.env(name, value);
            }
        }
        command
            .arg("run")
            .env("CONTROL_PLANE_BASE_URL", "https://api.openai.com")
            .env("CONTROL_PLANE_TUNNEL_ID", id)
            .env("CONTROL_PLANE_API_KEY", api_key)
            .env("MCP_SERVER_URL", url)
            .env("REMOTEDESK_MCP_KEY", pairing_key)
            .env(
                "MCP_EXTRA_HEADERS",
                "X-RemoteDesk-Pairing: env:REMOTEDESK_MCP_KEY",
            )
            .env("MCP_OAUTH_DISCOVERY", "disabled")
            .env("HEALTH_LISTEN_ADDR", "127.0.0.1:0")
            .env("NO_PROXY", "127.0.0.1")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .kill_on_drop(true);
        let mut child = command
            .spawn()
            .map_err(|_| "Não foi possível iniciar o cliente oficial do túnel.")?;
        let job =
            bind_to_app(&child).ok_or("O Windows bloqueou o isolamento do cliente do túnel.")?;
        let task = tokio::spawn(async move {
            tokio::select! {
                _ = child.wait() => {}
                _ = tokio::time::sleep_until(expires.into()) => { let _ = child.kill().await; }
            }
        });
        Ok(Self {
            id: id.to_owned(),
            task,
            _job: job,
        })
    }

    pub(crate) fn running(&self) -> bool {
        !self.task.is_finished()
    }
}

impl Drop for Tunnel {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::safe_id;

    #[test]
    fn accepts_only_official_tunnel_id_shapes() {
        let suffix = "a".repeat(32);
        assert!(safe_id(&format!("tunnel_{suffix}")));
        assert!(safe_id(&format!("tunnel_ab12_{suffix}")));
        assert!(!safe_id(&format!("tunnel__{suffix}")));
        assert!(!safe_id(&format!("https://example.test/tunnel_{suffix}")));
    }
}
