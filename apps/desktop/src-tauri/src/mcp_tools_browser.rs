use crate::{mcp_agent_session::AgentSessionManager, mcp_tools_execute::resolve_app_executable};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    process::Stdio,
    sync::Mutex,
    time::Duration,
};
use tokio::process::Command;

#[derive(Default)]
pub struct IsolatedBrowserManager {
    inner: Mutex<Option<BrowserInstance>>,
}

struct BrowserInstance {
    port: u16,
    child: std::process::Child,
    _profile_dir: tempfile::TempDir,
}

impl Drop for BrowserInstance {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl IsolatedBrowserManager {
    pub fn stop(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.take();
        }
    }

    fn ensure_running(&self) -> Result<u16, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Gerenciador de navegador indisponível.".to_owned())?;
        if let Some(inst) = guard.as_mut() {
            if inst.child.try_wait().ok().flatten().is_none() {
                return Ok(inst.port);
            }
            guard.take();
        }

        let (_, _, exe_path) = resolve_app_executable("msedge")
            .or_else(|| resolve_app_executable("chrome"))
            .or_else(|| resolve_app_executable("brave"))
            .ok_or_else(|| "Nenhum navegador Chromium (Edge, Chrome ou Brave) encontrado.".to_owned())?;

        let listener = std::net::TcpListener::bind(("127.0.0.1", 0))
            .map_err(|_| "Não foi possível reservar porta loopback para o navegador.".to_owned())?;
        let port = listener
            .local_addr()
            .map_err(|_| "Porta loopback indisponível.".to_owned())?
            .port();
        drop(listener);

        let profile_dir = tempfile::tempdir()
            .map_err(|_| "Não foi possível criar perfil temporário isolado.".to_owned())?;

        let child = std::process::Command::new(&exe_path)
            .args([
                &format!("--remote-debugging-port={port}"),
                "--remote-debugging-address=127.0.0.1",
                &format!("--user-data-dir={}", profile_dir.path().display()),
                "--no-first-run",
                "--no-default-browser-check",
                "about:blank",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "Não foi possível iniciar o navegador isolado.".to_owned())?;

        *guard = Some(BrowserInstance {
            port,
            child,
            _profile_dir: profile_dir,
        });
        Ok(port)
    }
}

static BROWSER: std::sync::OnceLock<IsolatedBrowserManager> = std::sync::OnceLock::new();

pub fn browser_manager() -> &'static IsolatedBrowserManager {
    BROWSER.get_or_init(IsolatedBrowserManager::default)
}

pub fn validate_http_url(raw: &str) -> Result<String, String> {
    let url = reqwest::Url::parse(raw.trim())
        .map_err(|_| "URL inválida. Informe uma URL http:// ou https:// completa.".to_owned())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Apenas URLs http:// ou https:// são permitidas.".to_owned());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("URLs com credenciais não são permitidas.".to_owned());
    }
    Ok(url.into())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserUrlArgs {
    pub url: String,
    pub tab_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserTabArgs {
    pub tab_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserClickArgs {
    pub selector: String,
    pub tab_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserFillArgs {
    pub selector: String,
    pub value: String,
    pub tab_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserScrollArgs {
    #[serde(default)]
    pub x: i32,
    #[serde(default = "default_scroll_y")]
    pub y: i32,
    pub tab_id: Option<String>,
}

fn default_scroll_y() -> i32 {
    400
}

const CDP_SCRIPT: &str = r#"
const payload = JSON.parse(process.argv[1]);
const base = `http://127.0.0.1:${payload.port}`;
async function cdpCall(wsUrl, method, params = {}) {
  return await new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const id = 1;
    const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('CDP timeout')); }, 12000);
    ws.addEventListener('open', () => ws.send(JSON.stringify({ id, method, params })));
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id === id) {
        clearTimeout(timer);
        try { ws.close(); } catch {}
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP ws error')); });
  });
}
async function getPages() {
  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(`${base}/json/list`);
      const list = await res.json();
      const pages = list.filter(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (pages.length) return pages;
    } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Navegador isolado não respondeu na porta CDP local.');
}
(async () => {
  const pages = await getPages();
  const target = payload.tabId ? pages.find(p => p.id === payload.tabId) : pages[0];
  if (!target) throw new Error('Aba não encontrada.');
  if (payload.op === 'open') {
    const res = await fetch(`${base}/json/new?${encodeURIComponent(payload.url)}`, { method: 'PUT' });
    const created = await res.json();
    console.log(JSON.stringify({ tabId: created.id, url: created.url, title: created.title }));
    return;
  }
  if (payload.op === 'close') {
    await fetch(`${base}/json/close/${encodeURIComponent(target.id)}`);
    console.log(JSON.stringify({ closed: true, tabId: target.id }));
    return;
  }
  if (payload.op === 'navigate') {
    await cdpCall(target.webSocketDebuggerUrl, 'Page.navigate', { url: payload.url });
    await new Promise(r => setTimeout(r, 800));
  }
  if (payload.op === 'click') {
    const expr = `(() => { const el = document.querySelector(${JSON.stringify(payload.selector)}); if (!el) return { ok: false, error: 'Elemento não encontrado' }; el.scrollIntoView({ block: 'center' }); el.click(); return { ok: true, tag: el.tagName }; })()`;
    const r = await cdpCall(target.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: expr, returnByValue: true });
    console.log(JSON.stringify(r.result?.value ?? { ok: false }));
    return;
  }
  if (payload.op === 'fill') {
    const expr = `(() => { const el = document.querySelector(${JSON.stringify(payload.selector)}); if (!el) return { ok: false, error: 'Campo não encontrado' }; el.focus(); el.value = ${JSON.stringify(payload.value)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return { ok: true }; })()`;
    const r = await cdpCall(target.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: expr, returnByValue: true });
    console.log(JSON.stringify(r.result?.value ?? { ok: false }));
    return;
  }
  if (payload.op === 'scroll') {
    const expr = `(() => { window.scrollBy(${Number(payload.x) || 0}, ${Number(payload.y) || 0}); return { scrollX: window.scrollX, scrollY: window.scrollY }; })()`;
    const r = await cdpCall(target.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: expr, returnByValue: true });
    console.log(JSON.stringify(r.result?.value ?? {}));
    return;
  }
  if (payload.op === 'text') {
    const expr = `({ title: document.title, url: location.href, text: (document.body?.innerText || '').slice(0, 12000) })`;
    const r = await cdpCall(target.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: expr, returnByValue: true });
    console.log(JSON.stringify(r.result?.value ?? {}));
    return;
  }
  const expr = `({ title: document.title, url: location.href, elements: Array.from(document.querySelectorAll('a,button,input,select,textarea,[role=button]')).slice(0, 60).map((el, i) => ({ index: i, tag: el.tagName.toLowerCase(), id: el.id || null, type: el.getAttribute('type'), text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 80) })) })`;
  const r = await cdpCall(target.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: expr, returnByValue: true });
  console.log(JSON.stringify({ tabId: target.id, ...(r.result?.value ?? {}) }));
})().catch(err => { console.error(err.message || String(err)); process.exit(1); });
"#;

pub async fn run_browser_op(
    session: &AgentSessionManager,
    op: &str,
    url: Option<&str>,
    tab_id: Option<&str>,
    selector: Option<&str>,
    value: Option<&str>,
    scroll_xy: Option<(i32, i32)>,
) -> Result<Value, String> {
    let url = url.map(validate_http_url).transpose()?;
    let port = session.with_session(|state| {
        verify_browser_permission(state.permissions.execute_catalog, state.control_paused, op)?;
        browser_manager().ensure_running()
    })?;
    let payload = json!({
        "port": port,
        "op": op,
        "url": url,
        "tabId": tab_id,
        "selector": selector,
        "value": value,
        "x": scroll_xy.map(|v| v.0).unwrap_or(0),
        "y": scroll_xy.map(|v| v.1).unwrap_or(0),
    });

    let mut cmd = Command::new("node.exe");
    cmd.args(["-e", CDP_SCRIPT, &payload.to_string()])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);

    let child = cmd
        .spawn()
        .map_err(|_| "Node.js não disponível para automação CDP local.".to_owned())?;
    let output = tokio::time::timeout(Duration::from_secs(15), child.wait_with_output())
        .await
        .map_err(|_| "Operação no navegador excedeu o tempo limite.".to_owned())?
        .map_err(|_| "Falha ao executar automação do navegador.".to_owned())?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Falha no navegador isolado: {}", err.trim()));
    }
    let out = String::from_utf8_lossy(&output.stdout);
    serde_json::from_str(out.trim()).map_err(|_| "Resposta inválida do navegador isolado.".to_owned())
}

fn verify_browser_permission(authorized: bool, paused: bool, op: &str) -> Result<(), String> {
    if !authorized {
        return Err("Permissão para usar o navegador isolado não concedida.".to_owned());
    }
    if paused && !matches!(op, "snapshot" | "text") {
        return Err("Controle pausado pelo usuário no RemoteDesk.".to_owned());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_http_and_https_urls_only() {
        assert!(validate_http_url("https://github.com").is_ok());
        assert!(validate_http_url("http://127.0.0.1:3000").is_ok());
        assert!(validate_http_url("file:///C:/Windows/win.ini").is_err());
        assert!(validate_http_url("javascript:alert(1)").is_err());
        assert!(validate_http_url("https://usuario:senha@example.com").is_err());
    }

    #[test]
    fn session_grant_covers_browser_actions_and_human_pause_blocks_mutations() {
        for op in ["open", "navigate", "click", "fill", "scroll", "close"] {
            assert!(verify_browser_permission(true, false, op).is_ok());
            assert!(verify_browser_permission(true, true, op).is_err());
            assert!(verify_browser_permission(false, false, op).is_err());
        }
        assert!(verify_browser_permission(true, true, "text").is_ok());
    }
}
