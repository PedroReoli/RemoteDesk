use crate::mcp_oauth::{WebAccess, METADATA_PATH};
use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, State},
    http::{header, HeaderMap, Method, StatusCode, Uri},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand_core::{OsRng, RngCore};
use reqwest::{Client, Url};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    env, fs,
    path::PathBuf,
    process::Stdio,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::process::Command;
use zeroize::Zeroizing;

const DEFAULT_PUBLIC_HOST: &str = "mcp.reolicodeapi.com";
const DEFAULT_SSH_TARGET: &str = "mcp-tunnel@desk.reolicodeapi.com";
const DEFAULT_SSH_KEY_REL: &str = ".ssh/id_ed25519_remotedesk_mcp_tunnel";
const DEFAULT_SUBJECT: &str = "local-pilot-owner";
const SCOPE: &str = "remotedesk:diagnostics";
const GATEWAY_PORT: u16 = 40126;
const UPSTREAM_MCP_PORT: u16 = 40124;

#[derive(Clone)]
struct Interaction {
    client_id: String,
    redirect_uri: String,
    challenge: String,
    state: String,
    expires: Instant,
}

#[derive(Clone)]
struct TokenEntry {
    client_id: String,
    expires: Instant,
}

struct OAuthStore {
    issuer: String,
    approval_code: Zeroizing<String>,
    introspection_secret: Zeroizing<String>,
    deadline: Instant,
    attempts: u32,
    clients_file: PathBuf,
    clients: HashMap<String, Vec<String>>,
    interactions: HashMap<String, Interaction>,
    codes: HashMap<String, Interaction>,
    tokens: HashMap<String, TokenEntry>,
    http: Client,
}

pub(crate) struct BuiltinWebTunnel {
    pub(crate) approval_code: Zeroizing<String>,
    pub(crate) expires: Instant,
    gateway_task: tokio::task::JoinHandle<()>,
    ssh_task: tokio::task::JoinHandle<()>,
    #[cfg(windows)]
    _job: Option<std::os::windows::io::OwnedHandle>,
}

impl Drop for BuiltinWebTunnel {
    fn drop(&mut self) {
        self.gateway_task.abort();
        self.ssh_task.abort();
    }
}

fn random_b64() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

fn constant_eq(a: &str, b: &str) -> bool {
    let da = Sha256::digest(a.as_bytes());
    let db = Sha256::digest(b.as_bytes());
    da == db
}

pub fn valid_chatgpt_callback(value: &str) -> bool {
    let Some(rest) = value.strip_prefix("https://chatgpt.com/") else {
        return false;
    };
    if rest == "connector_platform_oauth_redirect" {
        return true;
    }
    if let Some(suffix) = rest.strip_prefix("connector/oauth/") {
        return !suffix.is_empty()
            && suffix.len() <= 180
            && suffix
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'));
    }
    false
}

fn escape_html(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn html_page(status: StatusCode, body: &str, nonce: Option<&str>) -> Response {
    let base_csp = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'";
    let csp = match nonce {
        Some(n) => format!("{base_csp}; script-src 'nonce-{n}'"),
        None => base_csp.to_owned(),
    };
    let referrer = if nonce.is_some() {
        "no-referrer"
    } else {
        "same-origin"
    };
    let doc = format!(
        "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Domus RemoteDesk</title><style>body{{font-family:system-ui,sans-serif;background:#0d1117;color:#e6edf3;margin:0;padding:24px;display:flex;justify-content:center}}main{{max-width:460px;width:100%;background:#161b22;border:1px solid #30363d;border-radius:12px;padding:24px}}h1{{font-size:20px;margin:0 0 12px}}p{{font-size:14px;line-height:1.5;color:#9da7b3}}label{{display:block;font-size:13px;font-weight:600;margin:16px 0 6px}}input[type=password]{{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #30363d;background:#0d1117;color:#e6edf3;font-size:14px}}button{{margin-top:16px;width:100%;padding:10px 16px;border:0;border-radius:8px;background:#00b4d8;color:#041218;font-weight:700;font-size:14px;cursor:pointer}}.error{{color:#ff7b72;font-weight:600}}</style></head><body><main>{body}</main></body></html>"
    );
    (
        status,
        [
            (header::CACHE_CONTROL, "no-store".to_owned()),
            (header::CONTENT_SECURITY_POLICY, csp),
            (header::REFERRER_POLICY, referrer.to_owned()),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_owned()),
        ],
        Html(doc),
    )
        .into_response()
}

fn consent_form(interaction_id: &str, invalid: bool) -> Response {
    let err = if invalid {
        "<p class=\"error\" role=\"alert\">Código incorreto. Copie novamente pelo RemoteDesk.</p>"
    } else {
        ""
    };
    let body = format!(
        "<h1>Conectar ao ChatGPT</h1><p>Permita que o ChatGPT acesse este computador via RemoteDesk durante esta sessão.</p><form action=\"/approve\" method=\"post\"><input type=\"hidden\" name=\"interaction\" value=\"{}\">{err}<label for=\"approval\">Código de autorização</label><input id=\"approval\" type=\"password\" name=\"password\" required autocomplete=\"off\" spellcheck=\"false\" maxlength=\"43\"><p>No RemoteDesk, abra <strong>Configurações → Pareamento MCP → No meu PC</strong> e clique em <strong>Copiar código OAuth</strong>.</p><button type=\"submit\">Autorizar conexão</button></form>",
        escape_html(interaction_id)
    );
    html_page(
        if invalid {
            StatusCode::BAD_REQUEST
        } else {
            StatusCode::OK
        },
        &body,
        None,
    )
}

fn complete_approval(redirect_href: &str) -> Response {
    let nonce = random_b64();
    let href = escape_html(redirect_href);
    let body = format!(
        "<h1>Conexão autorizada</h1><p>Aguarde enquanto voltamos ao ChatGPT.</p><a id=\"oauth-return\" href=\"{href}\" rel=\"noreferrer\">Voltar ao ChatGPT</a><script nonce=\"{nonce}\">window.location.replace(document.getElementById('oauth-return').href)</script>"
    );
    html_page(StatusCode::OK, &body, Some(&nonce))
}

fn parse_kv_pairs(raw: &str) -> Result<HashMap<String, String>, ()> {
    let fake = Url::parse(&format!("https://x.invalid/?{raw}")).map_err(|_| ())?;
    let mut map = HashMap::new();
    for (k, v) in fake.query_pairs() {
        if map.insert(k.into_owned(), v.into_owned()).is_some() {
            return Err(());
        }
    }
    Ok(map)
}

fn parse_form(bytes: &[u8]) -> Result<HashMap<String, String>, ()> {
    parse_kv_pairs(std::str::from_utf8(bytes).map_err(|_| ())?)
}

fn parse_query(uri: &Uri) -> Result<HashMap<String, String>, ()> {
    parse_kv_pairs(uri.query().unwrap_or(""))
}

fn load_clients(path: &PathBuf, issuer: &str) -> HashMap<String, Vec<String>> {
    let mut out = HashMap::new();
    let Ok(raw) = fs::read_to_string(path) else {
        return out;
    };
    let Ok(json) = serde_json::from_str::<Value>(&raw) else {
        return out;
    };
    let Some(entries) = json.get(issuer).and_then(|v| v.as_array()) else {
        return out;
    };
    for item in entries {
        let Some(cid) = item.get("client_id").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(uris) = item.get("redirect_uris").and_then(|v| v.as_array()) else {
            continue;
        };
        let parsed: Vec<String> = uris
            .iter()
            .filter_map(|u| u.as_str().map(str::to_owned))
            .collect();
        if !parsed.is_empty() && parsed.iter().all(|u| valid_chatgpt_callback(u)) {
            out.insert(cid.to_owned(), parsed);
        }
    }
    out
}

fn save_clients(path: &PathBuf, issuer: &str, clients: &HashMap<String, Vec<String>>) {
    let mut root = fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .filter(|v| v.is_object())
        .unwrap_or_else(|| json!({}));
    let list: Vec<Value> = clients
        .iter()
        .map(|(cid, uris)| json!({ "client_id": cid, "redirect_uris": uris }))
        .collect();
    root[issuer] = Value::Array(list);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(
        path,
        serde_json::to_string_pretty(&root).unwrap_or_default(),
    );
}

fn default_ssh_key_path() -> Option<PathBuf> {
    let home = env::var_os("USERPROFILE").or_else(|| env::var_os("HOME"))?;
    let path = PathBuf::from(home).join(DEFAULT_SSH_KEY_REL);
    path.is_file().then_some(path)
}

#[cfg(windows)]
fn bind_ssh_to_app(child: &tokio::process::Child) -> Option<std::os::windows::io::OwnedHandle> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    let process = child.raw_handle()?;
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
            std::mem::size_of_val(&limits) as u32,
        ) != 0
            && AssignProcessToJobObject(job.as_raw_handle(), process) != 0
    };
    ok.then_some(job)
}

pub(crate) fn start_builtin_if_available(
    expires: Instant,
) -> Result<Option<(WebAccess, BuiltinWebTunnel)>, &'static str> {
    let Some(ssh_key) = default_ssh_key_path() else {
        return Ok(None);
    };
    let host = env::var("REMOTEDESK_PILOT_PUBLIC_HOST").ok().filter(|s| !s.trim().is_empty()).unwrap_or_else(|| DEFAULT_PUBLIC_HOST.to_owned());
    let ssh_target = env::var("REMOTEDESK_PILOT_SSH_TARGET").ok().filter(|s| !s.trim().is_empty()).unwrap_or_else(|| DEFAULT_SSH_TARGET.to_owned());
    let issuer = format!("https://{host}");
    let public_url = format!("{issuer}/mcp");
    let approval_code = Zeroizing::new(random_b64());
    let introspection_secret = Zeroizing::new(random_b64());
    let clients_file = env::var_os("LOCALAPPDATA")
        .map(|d| PathBuf::from(d).join("Domus RemoteDesk").join("mcp-oauth-clients.json"))
        .unwrap_or_else(|| PathBuf::from("mcp-oauth-clients.json"));
    let clients = load_clients(&clients_file, &issuer);

    let listener = std::net::TcpListener::bind(("127.0.0.1", GATEWAY_PORT))
        .and_then(|l| { l.set_nonblocking(true)?; Ok(l) })
        .and_then(tokio::net::TcpListener::from_std)
        .map_err(|_| "Não foi possível abrir o gateway OAuth local na porta 40126.")?;

    let proxy_client = Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|_| "Falha ao inicializar cliente proxy local.")?;

    let store = Arc::new(Mutex::new(OAuthStore {
        issuer: issuer.clone(),
        approval_code: approval_code.clone(),
        introspection_secret: introspection_secret.clone(),
        deadline: expires,
        attempts: 0,
        clients_file,
        clients,
        interactions: HashMap::new(),
        codes: HashMap::new(),
        tokens: HashMap::new(),
        http: proxy_client,
    }));

    let app = Router::new()
        .route("/.well-known/oauth-authorization-server", get(oauth_metadata))
        .route("/register", post(oauth_register))
        .route("/authorize", get(oauth_authorize))
        .route("/approve", post(oauth_approve))
        .route("/token", post(oauth_token))
        .route("/introspect", post(oauth_introspect))
        .route("/mcp", get(proxy_mcp).post(proxy_mcp))
        .route(METADATA_PATH, get(proxy_mcp))
        .layer(DefaultBodyLimit::max(256 * 1024))
        .with_state(store);

    let gateway_task = tokio::spawn(async move {
        tokio::select! {
            _ = axum::serve(listener, app) => {}
            _ = tokio::time::sleep_until(expires.into()) => {}
        }
    });

    let mut cmd = Command::new("ssh");
    cmd.args(["-i", &ssh_key.to_string_lossy(), "-N", "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=3", "-R", &format!("127.0.0.1:{GATEWAY_PORT}:127.0.0.1:{GATEWAY_PORT}"), &ssh_target])
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|_| "Não foi possível iniciar o túnel SSH para o MCP.")?;
    #[cfg(windows)]
    let job = bind_ssh_to_app(&child);
    let ssh_task = tokio::spawn(async move {
        tokio::select! {
            _ = child.wait() => {}
            _ = tokio::time::sleep_until(expires.into()) => { let _ = child.kill().await; }
        }
    });

    let web = WebAccess::new_builtin(
        &public_url,
        UPSTREAM_MCP_PORT,
        &issuer,
        &format!("http://127.0.0.1:{GATEWAY_PORT}/introspect"),
        "remotedesk",
        introspection_secret.as_str(),
        DEFAULT_SUBJECT,
    )?;

    Ok(Some((
        web,
        BuiltinWebTunnel {
            approval_code,
            expires,
            gateway_task,
            ssh_task,
            #[cfg(windows)]
            _job: job,
        },
    )))
}

async fn oauth_metadata(State(store): State<Arc<Mutex<OAuthStore>>>) -> Response {
    let issuer = store.lock().map(|s| s.issuer.clone()).unwrap_or_default();
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({
            "issuer": issuer,
            "authorization_endpoint": format!("{issuer}/authorize"),
            "token_endpoint": format!("{issuer}/token"),
            "registration_endpoint": format!("{issuer}/register"),
            "response_types_supported": ["code"],
            "grant_types_supported": ["authorization_code"],
            "code_challenge_methods_supported": ["S256"],
            "token_endpoint_auth_methods_supported": ["none"],
            "authorization_response_iss_parameter_supported": true,
            "scopes_supported": [SCOPE],
        })),
    )
        .into_response()
}

async fn oauth_register(
    State(store): State<Arc<Mutex<OAuthStore>>>,
    Json(body): Json<Value>,
) -> Response {
    let Some(arr) = body.get("redirect_uris").and_then(|v| v.as_array()) else {
        return (StatusCode::BAD_REQUEST, Json(json!({"error": "invalid_redirect_uri"}))).into_response();
    };
    let redirects: Vec<String> = arr
        .iter()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect();
    if redirects.is_empty()
        || redirects.len() > 4
        || redirects.len() != arr.len()
        || !redirects.iter().all(|u| valid_chatgpt_callback(u))
    {
        return (StatusCode::BAD_REQUEST, Json(json!({"error": "invalid_redirect_uri"}))).into_response();
    }
    let Ok(mut s) = store.lock() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    if s.clients.len() >= 32 {
        return (StatusCode::TOO_MANY_REQUESTS, Json(json!({"error": "temporarily_unavailable"}))).into_response();
    }
    let cid = random_b64();
    s.clients.insert(cid.clone(), redirects.clone());
    save_clients(&s.clients_file, &s.issuer, &s.clients);
    (
        StatusCode::CREATED,
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({
            "client_id": cid,
            "redirect_uris": redirects,
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
            "grant_types": ["authorization_code"],
            "scope": SCOPE
        })),
    )
        .into_response()
}

async fn oauth_authorize(State(store): State<Arc<Mutex<OAuthStore>>>, uri: Uri) -> Response {
    let Ok(q) = parse_query(&uri) else {
        return html_page(StatusCode::BAD_REQUEST, "<h1>Solicitação inválida</h1>", None);
    };
    let client_id = q.get("client_id").cloned().unwrap_or_default();
    let redirect_uri = q.get("redirect_uri").cloned().unwrap_or_default();
    let challenge = q.get("code_challenge").cloned().unwrap_or_default();
    let state = q.get("state").cloned().unwrap_or_default();
    let response_type = q.get("response_type").map(String::as_str).unwrap_or("");
    let method = q.get("code_challenge_method").map(String::as_str).unwrap_or("");
    let scopes_ok = q
        .get("scope")
        .map(String::as_str)
        .unwrap_or(SCOPE)
        .split(' ')
        .all(|item| item == SCOPE);

    let Ok(mut s) = store.lock() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let resource_ok = q
        .get("resource")
        .is_none_or(|r| r == &format!("{}/mcp", s.issuer));
    let client_ok = s
        .clients
        .get(&client_id)
        .is_some_and(|list| list.contains(&redirect_uri));
    let challenge_ok = challenge.len() == 43
        && challenge
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'));

    if !client_ok
        || response_type != "code"
        || method != "S256"
        || !challenge_ok
        || state.is_empty()
        || state.len() > 1024
        || !resource_ok
        || !scopes_ok
    {
        return html_page(
            StatusCode::BAD_REQUEST,
            "<h1>Solicitação inválida ou expirada</h1><p>Volte aos Plugins do ChatGPT e tente conectar novamente.</p>",
            None,
        );
    }

    let now = Instant::now();
    s.interactions.retain(|_, v| v.expires > now);
    if s.interactions.len() >= 64 {
        return (StatusCode::TOO_MANY_REQUESTS, Json(json!({"error": "temporarily_unavailable"}))).into_response();
    }
    let id = random_b64();
    let exp = (now + Duration::from_secs(180)).min(s.deadline);
    s.interactions.insert(
        id.clone(),
        Interaction {
            client_id,
            redirect_uri,
            challenge,
            state,
            expires: exp,
        },
    );
    consent_form(&id, false)
}

async fn oauth_approve(
    State(store): State<Arc<Mutex<OAuthStore>>>,
    headers: HeaderMap,
    bytes: Bytes,
) -> Response {
    let Ok(data) = parse_form(&bytes) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let interaction_id = data.get("interaction").cloned().unwrap_or_default();
    let password = data.get("password").cloned().unwrap_or_default();

    let Ok(mut s) = store.lock() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    if headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) != Some(s.issuer.as_str()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if s.attempts >= 25 {
        return html_page(
            StatusCode::FORBIDDEN,
            "<h1>Limite de tentativas atingido</h1><p>Encerre e reinicie o servidor MCP no RemoteDesk para gerar um novo código.</p>",
            None,
        );
    }
    let now = Instant::now();
    if !s
        .interactions
        .get(&interaction_id)
        .is_some_and(|e| e.expires > now)
    {
        return html_page(
            StatusCode::BAD_REQUEST,
            "<h1>O pedido expirou</h1><p>Volte aos Plugins do ChatGPT e abra uma nova autorização.</p>",
            None,
        );
    }
    if !constant_eq(&password, &s.approval_code) {
        s.attempts += 1;
        return consent_form(&interaction_id, true);
    }
    let Some(entry) = s.interactions.remove(&interaction_id) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    s.codes.retain(|_, v| v.expires > now);
    let code = random_b64();
    let mut redirect = match Url::parse(&entry.redirect_uri) {
        Ok(u) => u,
        Err(_) => return StatusCode::BAD_REQUEST.into_response(),
    };
    redirect
        .query_pairs_mut()
        .append_pair("code", &code)
        .append_pair("state", &entry.state)
        .append_pair("iss", &s.issuer);
    let code_exp = (now + Duration::from_secs(90)).min(s.deadline);
    s.codes.insert(
        code,
        Interaction {
            expires: code_exp,
            ..entry
        },
    );
    complete_approval(redirect.as_str())
}

async fn oauth_token(State(store): State<Arc<Mutex<OAuthStore>>>, bytes: Bytes) -> Response {
    let Ok(data) = parse_form(&bytes) else {
        return (StatusCode::BAD_REQUEST, Json(json!({"error": "invalid_request"}))).into_response();
    };
    let code = data.get("code").map(String::as_str).unwrap_or("");
    let grant_type = data.get("grant_type").map(String::as_str).unwrap_or("");
    let client_id = data.get("client_id").map(String::as_str).unwrap_or("");
    let redirect_uri = data.get("redirect_uri").map(String::as_str).unwrap_or("");
    let verifier = data.get("code_verifier").map(String::as_str).unwrap_or("");

    let Ok(mut s) = store.lock() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let now = Instant::now();
    let Some(entry) = s.codes.remove(code).filter(|e| e.expires > now) else {
        return (StatusCode::BAD_REQUEST, Json(json!({"error": "invalid_grant"}))).into_response();
    };
    let resource_ok = data
        .get("resource")
        .is_none_or(|r| r == &format!("{}/mcp", s.issuer));
    let verifier_ok = (43..=128).contains(&verifier.len())
        && verifier
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'~' | b'-'));
    let computed = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    if grant_type != "authorization_code"
        || client_id != entry.client_id
        || redirect_uri != entry.redirect_uri
        || !resource_ok
        || !verifier_ok
        || !constant_eq(&computed, &entry.challenge)
    {
        return (StatusCode::BAD_REQUEST, Json(json!({"error": "invalid_grant"}))).into_response();
    }
    s.tokens.retain(|_, v| v.expires > now);
    let token = random_b64();
    let token_exp = (now + Duration::from_secs(20 * 60)).min(s.deadline);
    let expires_in = token_exp.saturating_duration_since(now).as_secs();
    s.tokens.insert(
        token.clone(),
        TokenEntry {
            client_id: entry.client_id,
            expires: token_exp,
        },
    );
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({
            "access_token": token,
            "token_type": "Bearer",
            "scope": SCOPE,
            "expires_in": expires_in
        })),
    )
        .into_response()
}

async fn oauth_introspect(
    State(store): State<Arc<Mutex<OAuthStore>>>,
    headers: HeaderMap,
    bytes: Bytes,
) -> Response {
    let Ok(data) = parse_form(&bytes) else {
        return (StatusCode::BAD_REQUEST, Json(json!({"active": false}))).into_response();
    };
    let Ok(s) = store.lock() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let expected = format!(
        "Basic {}",
        base64::engine::general_purpose::STANDARD
            .encode(format!("remotedesk:{}", s.introspection_secret.as_str()))
    );
    let auth = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !constant_eq(auth, &expected) {
        return (StatusCode::UNAUTHORIZED, Json(json!({"error": "invalid_client"}))).into_response();
    }
    let token = data.get("token").map(String::as_str).unwrap_or("");
    let now = Instant::now();
    let Some(entry) = s.tokens.get(token).filter(|e| e.expires > now) else {
        return Json(json!({ "active": false })).into_response();
    };
    Json(json!({
        "active": true,
        "iss": s.issuer,
        "sub": DEFAULT_SUBJECT,
        "aud": format!("{}/mcp", s.issuer),
        "scope": SCOPE,
        "client_id": entry.client_id
    }))
    .into_response()
}

async fn proxy_mcp(
    State(store): State<Arc<Mutex<OAuthStore>>>,
    method: Method,
    uri: Uri,
    headers: HeaderMap,
    bytes: Bytes,
) -> Response {
    let client = match store.lock() {
        Ok(s) => s.http.clone(),
        Err(_) => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    };
    let path = uri.path();
    let target = format!("http://127.0.0.1:{UPSTREAM_MCP_PORT}{path}");
    let req_method = match reqwest::Method::from_bytes(method.as_str().as_bytes()) {
        Ok(m) => m,
        Err(_) => return StatusCode::METHOD_NOT_ALLOWED.into_response(),
    };
    let mut req = client.request(req_method, target);
    let forward_headers: HashSet<&str> = [
        "authorization",
        "accept",
        "content-type",
        "mcp-protocol-version",
    ]
    .into_iter()
    .collect();
    for (name, val) in &headers {
        if forward_headers.contains(name.as_str()) {
            if let Ok(v) = val.to_str() {
                req = req.header(name.as_str(), v);
            }
        }
    }
    if !bytes.is_empty() {
        req = req.body(bytes.to_vec());
    }
    let Ok(resp) = req.send().await else {
        return (StatusCode::SERVICE_UNAVAILABLE, Json(json!({"error": "remotedesk_unavailable"}))).into_response();
    };
    let status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let mut builder = Response::builder().status(status);
    for (name, val) in resp.headers() {
        if let Ok(v) = val.to_str() {
            builder = builder.header(name.as_str(), v);
        }
    }
    let body = resp.bytes().await.unwrap_or_default();
    builder.body(axum::body::Body::from(body)).unwrap_or_else(|_| StatusCode::BAD_GATEWAY.into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_chatgpt_callbacks_only() {
        assert!(valid_chatgpt_callback(
            "https://chatgpt.com/connector_platform_oauth_redirect"
        ));
        assert!(valid_chatgpt_callback(
            "https://chatgpt.com/connector/oauth/abc_123-XYZ"
        ));
        assert!(!valid_chatgpt_callback("https://evil.example/cb"));
        assert!(!valid_chatgpt_callback("http://chatgpt.com/connector_platform_oauth_redirect"));
    }
}
