use crate::mcp_agent_session::confirm_windows_dialog;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;

const MAX_PROCESS_PAGE: usize = 100;

const MANAGEABLE_APPS: &[&str] = &[
    "notepad.exe",
    "calc.exe",
    "calculatorapp.exe",
    "mspaint.exe",
    "code.exe",
    "chrome.exe",
    "msedge.exe",
    "firefox.exe",
    "winword.exe",
    "excel.exe",
    "powerpnt.exe",
    "slack.exe",
    "ms-teams.exe",
    "teams.exe",
    "discord.exe",
    "vlc.exe",
    "spotify.exe",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageInfo {
    pub drive: String,
    pub total_gb: f64,
    pub free_gb: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfoResult {
    pub os: String,
    pub windows_version: String,
    pub app_version: String,
    pub architecture: String,
    pub cpu_logical_cores: usize,
    pub memory_total_mb: u64,
    pub memory_available_mb: u64,
    pub storage: Vec<StorageInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessEntry {
    pub pid: u32,
    pub name: String,
    pub threads: u32,
    pub working_set_mb: f64,
    pub manageable: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessesArgs {
    #[serde(default = "default_list_action")]
    pub action: String,
    pub pid: Option<u32>,
    pub filter: Option<String>,
    #[serde(default)]
    pub offset: usize,
    #[serde(default = "default_limit")]
    pub limit: usize,
}

fn default_list_action() -> String {
    "list".to_owned()
}

fn default_limit() -> usize {
    50
}

pub fn is_manageable_app(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    MANAGEABLE_APPS.contains(&lower.as_str())
}

#[cfg(windows)]
fn windows_version_string() -> String {
    #[repr(C)]
    struct OsVersionInfoExW {
        dw_os_version_info_size: u32,
        dw_major_version: u32,
        dw_minor_version: u32,
        dw_build_number: u32,
        dw_platform_id: u32,
        sz_csd_version: [u16; 128],
        w_service_pack_major: u16,
        w_service_pack_minor: u16,
        w_suite_mask: u16,
        w_product_type: u8,
        w_reserved: u8,
    }
    type RtlGetVersionFn = unsafe extern "system" fn(*mut OsVersionInfoExW) -> i32;

    use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
    let module_name: Vec<u16> = "ntdll.dll\0".encode_utf16().collect();
    let handle = unsafe { GetModuleHandleW(module_name.as_ptr()) };
    if !handle.is_null() {
        let proc = unsafe { GetProcAddress(handle, c"RtlGetVersion".as_ptr().cast()) };
        if let Some(func) = proc {
            let rtl_get_version: RtlGetVersionFn = unsafe { std::mem::transmute(func) };
            let mut info = OsVersionInfoExW {
                dw_os_version_info_size: std::mem::size_of::<OsVersionInfoExW>() as u32,
                dw_major_version: 0,
                dw_minor_version: 0,
                dw_build_number: 0,
                dw_platform_id: 0,
                sz_csd_version: [0; 128],
                w_service_pack_major: 0,
                w_service_pack_minor: 0,
                w_suite_mask: 0,
                w_product_type: 0,
                w_reserved: 0,
            };
            if unsafe { rtl_get_version(&mut info) } == 0 {
                let edition = if info.dw_major_version == 10 && info.dw_build_number >= 22000 {
                    "Windows 11"
                } else if info.dw_major_version == 10 {
                    "Windows 10"
                } else {
                    "Windows"
                };
                return format!(
                    "{edition} ({}.{}.{})",
                    info.dw_major_version, info.dw_minor_version, info.dw_build_number
                );
            }
        }
    }
    "Windows".to_owned()
}

#[cfg(not(windows))]
fn windows_version_string() -> String {
    std::env::consts::OS.to_owned()
}

#[cfg(windows)]
fn memory_mb() -> (u64, u64) {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut status = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    if unsafe { GlobalMemoryStatusEx(&mut status) } != 0 {
        (
            status.ullTotalPhys / (1024 * 1024),
            status.ullAvailPhys / (1024 * 1024),
        )
    } else {
        (0, 0)
    }
}

#[cfg(not(windows))]
fn memory_mb() -> (u64, u64) {
    (0, 0)
}

#[cfg(windows)]
fn fixed_storage() -> Vec<StorageInfo> {
    use windows_sys::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives,
    };
    const DRIVE_FIXED: u32 = 3;
    let mask = unsafe { GetLogicalDrives() };
    let mut out = Vec::new();
    for idx in 0..26u32 {
        if (mask & (1 << idx)) == 0 {
            continue;
        }
        let letter = (b'A' + idx as u8) as char;
        let root = format!("{letter}:\\");
        let root_w: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
        if unsafe { GetDriveTypeW(root_w.as_ptr()) } != DRIVE_FIXED {
            continue;
        }
        let mut avail = 0u64;
        let mut total = 0u64;
        let mut free = 0u64;
        if unsafe {
            GetDiskFreeSpaceExW(
                root_w.as_ptr(),
                &mut avail as *mut u64,
                &mut total as *mut u64,
                &mut free as *mut u64,
            )
        } != 0
        {
            let gb = 1024.0 * 1024.0 * 1024.0;
            out.push(StorageInfo {
                drive: root,
                total_gb: ((total as f64 / gb) * 10.0).round() / 10.0,
                free_gb: ((avail as f64 / gb) * 10.0).round() / 10.0,
            });
        }
    }
    out
}

#[cfg(not(windows))]
fn fixed_storage() -> Vec<StorageInfo> {
    Vec::new()
}

pub fn collect_system_info() -> SystemInfoResult {
    let (memory_total_mb, memory_available_mb) = memory_mb();
    let cpu_logical_cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1);
    SystemInfoResult {
        os: std::env::consts::OS.to_owned(),
        windows_version: windows_version_string(),
        app_version: env!("CARGO_PKG_VERSION").to_owned(),
        architecture: std::env::consts::ARCH.to_owned(),
        cpu_logical_cores,
        memory_total_mb,
        memory_available_mb,
        storage: fixed_storage(),
    }
}

#[cfg(windows)]
pub fn list_session_processes(
    filter: Option<&str>,
    offset: usize,
    limit: usize,
) -> Result<(Vec<ProcessEntry>, usize), String> {
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS},
            RemoteDesktop::ProcessIdToSessionId,
            Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ},
        },
    };
    let mut current_session = 0u32;
    if unsafe { ProcessIdToSessionId(std::process::id(), &mut current_session) } == 0 {
        return Err("Não foi possível identificar a sessão atual do Windows.".to_owned());
    }
    let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snapshot.is_null() || snapshot as isize == -1 {
        return Err("Falha ao enumerar processos do sistema.".to_owned());
    }
    struct Guard(windows_sys::Win32::Foundation::HANDLE);
    impl Drop for Guard {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
    let _snap_guard = Guard(snapshot);

    let mut entry = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut all = Vec::new();
    let filter_lower = filter.map(|s| s.trim().to_ascii_lowercase());
    let mut ok = unsafe { Process32FirstW(snapshot, &mut entry) } != 0;
    while ok {
        let pid = entry.th32ProcessID;
        if pid != 0 {
            let mut proc_session = 0u32;
            let same_session = unsafe { ProcessIdToSessionId(pid, &mut proc_session) } != 0
                && proc_session == current_session;
            if same_session {
                let end = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
                let matches = filter_lower
                    .as_ref()
                    .is_none_or(|q| name.to_ascii_lowercase().contains(q));
                if matches {
                    let mut working_set_mb = 0.0;
                    let handle = unsafe {
                        OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid)
                    };
                    if !handle.is_null() {
                        let mut counters = PROCESS_MEMORY_COUNTERS {
                            cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
                            ..Default::default()
                        };
                        if unsafe {
                            K32GetProcessMemoryInfo(
                                handle,
                                &mut counters,
                                std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32,
                            )
                        } != 0
                        {
                            working_set_mb = ((counters.WorkingSetSize as f64 / (1024.0 * 1024.0))
                                * 10.0)
                                .round()
                                / 10.0;
                        }
                        unsafe {
                            CloseHandle(handle);
                        }
                    }
                    all.push(ProcessEntry {
                        pid,
                        manageable: pid != std::process::id() && is_manageable_app(&name),
                        name,
                        threads: entry.cntThreads,
                        working_set_mb,
                    });
                }
            }
        }
        ok = unsafe { Process32NextW(snapshot, &mut entry) } != 0;
    }
    all.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()).then(a.pid.cmp(&b.pid)));
    let total = all.len();
    let capped = limit.clamp(1, MAX_PROCESS_PAGE);
    let page = all.into_iter().skip(offset).take(capped).collect();
    Ok((page, total))
}

#[cfg(not(windows))]
pub fn list_session_processes(
    _filter: Option<&str>,
    _offset: usize,
    _limit: usize,
) -> Result<(Vec<ProcessEntry>, usize), String> {
    Ok((Vec::new(), 0))
}

#[cfg(windows)]
pub async fn manage_authorized_process(
    action: &str,
    pid: u32,
) -> Result<Value, String> {
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::RemoteDesktop::ProcessIdToSessionId,
        System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, TerminateProcess,
            PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
        },
    };
    if pid == 0 || pid == std::process::id() {
        return Err("Não é permitido encerrar ou reiniciar o próprio RemoteDesk ou o sistema.".to_owned());
    }
    let (processes, _) = list_session_processes(None, 0, 500)?;
    let target = processes
        .into_iter()
        .find(|p| p.pid == pid)
        .ok_or_else(|| "Processo não encontrado na sessão atual do usuário.".to_owned())?;
    if !target.manageable {
        return Err(format!(
            "O processo '{}' não faz parte da lista de aplicações autorizadas para controle.",
            target.name
        ));
    }

    let mut current_session = 0u32;
    let mut target_session = 0u32;
    if unsafe { ProcessIdToSessionId(std::process::id(), &mut current_session) } == 0
        || unsafe { ProcessIdToSessionId(pid, &mut target_session) } == 0
        || current_session != target_session
    {
        return Err("Processo pertence a outra sessão de usuário.".to_owned());
    }

    let exe_path = if action == "restart" {
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if handle.is_null() {
            return Err("Não foi possível consultar o caminho do aplicativo.".to_owned());
        }
        let mut buf = vec![0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = unsafe { QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len) } != 0;
        unsafe { CloseHandle(handle) };
        if !ok || len == 0 {
            return Err("Caminho do executável indisponível para reinício.".to_owned());
        }
        Some(String::from_utf16_lossy(&buf[..len as usize]))
    } else {
        None
    };

    let verb = if action == "restart" { "Reiniciar" } else { "Encerrar" };
    let title = "RemoteDesk: confirmar ação em aplicativo";
    let body = format!(
        "Um cliente MCP conectado solicitou {verb} o seguinte aplicativo:\n\nAplicativo: {}\nPID: {}\n\nConfirma esta ação agora?",
        target.name, target.pid
    );
    let confirmed = tokio::task::spawn_blocking(move || confirm_windows_dialog(title, &body))
        .await
        .map_err(|_| "Falha ao exibir confirmação no Windows.".to_owned())?;
    if !confirmed {
        return Err("Ação no processo recusada pelo usuário no Windows.".to_owned());
    }

    let handle = unsafe { OpenProcess(PROCESS_TERMINATE, 0, pid) };
    if handle.is_null() {
        return Err("Sem permissão para encerrar este processo (pode exigir elevação).".to_owned());
    }
    let terminated = unsafe { TerminateProcess(handle, 1) } != 0;
    unsafe { CloseHandle(handle) };
    if !terminated {
        return Err("Falha ao encerrar o processo no Windows.".to_owned());
    }

    if let Some(path) = exe_path {
        tokio::time::sleep(std::time::Duration::from_millis(350)).await;
        let child = std::process::Command::new(&path)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|_| "Processo encerrado, mas não foi possível reiniciá-lo.".to_owned())?;
        return Ok(json!({
            "action": "restart",
            "previousPid": pid,
            "newPid": child.id(),
            "name": target.name,
            "restarted": true
        }));
    }

    Ok(json!({
        "action": "terminate",
        "pid": pid,
        "name": target.name,
        "terminated": true
    }))
}

#[cfg(not(windows))]
pub async fn manage_authorized_process(_action: &str, _pid: u32) -> Result<Value, String> {
    Err("Controle de processos exige Windows.".to_owned())
}

pub fn manageable_app_allowlist() -> &'static [&'static str] {
    let _ = HashSet::<&str>::new;
    MANAGEABLE_APPS
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_info_omits_identifiers_and_reports_arch() {
        let info = collect_system_info();
        assert!(!info.architecture.is_empty());
        assert!(info.cpu_logical_cores >= 1);
        assert_eq!(info.app_version, env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn manageable_apps_rejects_system_and_self() {
        assert!(is_manageable_app("notepad.exe"));
        assert!(!is_manageable_app("lsass.exe"));
        assert!(!is_manageable_app("powershell.exe"));
        assert!(!is_manageable_app("domus-remotedesk.exe"));
    }
}
