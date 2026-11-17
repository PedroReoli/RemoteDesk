//! Host decisions originate in a native dialog, never in renderer-supplied booleans.
use crate::agent_pairing::{client, response, response_limited, AgentCredentials, PairingState};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    time::{Duration, Instant},
};
use tauri::State;
use time::{format_description::well_known::Rfc3339, OffsetDateTime};
use tokio::sync::Mutex;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub id: String,
    pub device_id: String,
    pub operator_id: String,
    pub scope: String,
    pub status: String,
    pub expires_at: String,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostEntry {
    pub request: Request,
    pub local_status: String,
    pub message: String,
}
struct Tracked {
    entry: HostEntry,
    origin: String,
    deadline: Instant,
    auth_deadline: Instant,
    stopped: bool,
}
#[derive(Default)]
pub struct ConsentState {
    rows: Mutex<BTreeMap<String, Tracked>>,
    operation: Mutex<()>,
    pub(crate) revocations: crate::revocation_store::RevocationStore,
    pub(crate) native_audit: crate::native_audit_store::NativeAuditStore,
}

fn identifier(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_ .@".contains(c))
}
fn validate(request: &Request, credentials: &AgentCredentials) -> Result<Instant, String> {
    if request.device_id != credentials.device
        || !identifier(&request.id)
        || !identifier(&request.operator_id)
        || !matches!(request.scope.as_str(), "VIEW" | "CONTROL")
    {
        return Err("Pedido incompatível com a identidade local.".into());
    }
    let expires = OffsetDateTime::parse(&request.expires_at, &Rfc3339)
        .map_err(|_| "Prazo de pedido inválido.")?;
    let remaining = (expires - OffsetDateTime::now_utc()).whole_milliseconds();
    if !(1..=150_000).contains(&remaining) {
        return Err("Pedido expirado ou prazo incompatível. Sincronize o relógio Windows.".into());
    }
    Ok(Instant::now() + Duration::from_millis((remaining as u64).min(120_000)))
}
pub(crate) fn same_request(a: &Request, b: &Request) -> bool {
    a.id == b.id
        && a.device_id == b.device_id
        && a.operator_id == b.operator_id
        && a.scope == b.scope
        && a.expires_at == b.expires_at
}
async fn pending(credentials: &AgentCredentials) -> Result<Vec<Request>, String> {
    let rows: Vec<Request> = response_limited(
        client()?
            .get(format!(
                "{}/api/v1/session-requests/pending",
                credentials.origin
            ))
            .bearer_auth(credentials.token.as_str())
            .send()
            .await
            .map_err(|_| "Falha ao consultar pedidos; acesso remoto bloqueado.")?,
        65536,
    )
    .await?;
    if rows.len() > 50 {
        return Err("Quantidade de pedidos excedeu o contrato.".into());
    }
    for request in &rows {
        validate(request, credentials)?;
        if request.status != "PENDING" {
            return Err("Estado de pedido inesperado.".into());
        }
    }
    Ok(rows)
}
async fn decide(
    credentials: &AgentCredentials,
    request: &Request,
    decision: &str,
) -> Result<Request, String> {
    let mut url = reqwest::Url::parse(&credentials.origin).map_err(|_| "Origem inválida.")?;
    url.path_segments_mut()
        .map_err(|_| "Origem inválida.")?
        .extend(["api", "v1", "session-requests", &request.id, "decision"]);
    let result: Request = response(
        client()?
            .post(url)
            .bearer_auth(credentials.token.as_str())
            .json(&serde_json::json!({ "decision": decision }))
            .send()
            .await
            .map_err(|_| "Decisão não confirmada pela API; acesso remoto bloqueado.")?,
    )
    .await?;
    let expected = match decision {
        "APPROVE" => "APPROVED",
        "DENY" => "DENIED",
        "REVOKE" => "REVOKED",
        _ => return Err("Decisão inválida.".into()),
    };
    if !same_request(request, &result) || result.status != expected {
        return Err("Resposta de decisão incompatível; acesso bloqueado.".into());
    }
    Ok(result)
}

#[derive(Deserialize)]
struct NativeEventResult {
    recorded: bool,
    resolution: String,
}

pub(crate) async fn record_native_event(
    credentials: &AgentCredentials,
    request_id: &str,
    session_id: &str,
    event: &str,
    display_id: u32,
    control_enabled: bool,
) -> Result<String, String> {
    if !matches!(event, "MEDIA_STARTED" | "MEDIA_STOPPED") {
        return Err("Evento nativo inválido.".into());
    }
    let mut url = reqwest::Url::parse(&credentials.origin).map_err(|_| "Origem inválida.")?;
    url.path_segments_mut()
        .map_err(|_| "Origem inválida.")?
        .extend(["api", "v1", "session-requests", request_id, "native-events"]);
    let result: NativeEventResult = response(
        client()?
            .post(url)
            .bearer_auth(credentials.token.as_str())
            .json(&serde_json::json!({
                "sessionId": session_id,
                "event": event,
                "displayId": display_id,
                "controlEnabled": control_enabled,
            }))
            .send()
            .await
            .map_err(|_| "Auditoria nativa não confirmada pela API.")?,
    )
    .await?;
    if !result.recorded {
        return Err("Auditoria nativa rejeitada pela API.".into());
    }
    let valid = match event {
        "MEDIA_STARTED" => result.resolution == "STARTED",
        "MEDIA_STOPPED" => matches!(result.resolution.as_str(), "STOPPED" | "NOT_STARTED"),
        _ => false,
    };
    if !valid {
        return Err("Resolução de auditoria nativa inválida.".into());
    }
    Ok(result.resolution)
}

#[cfg(windows)]
fn prompt(request: &Request, origin: &str, context: &str) -> Result<bool, String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDCANCEL, IDNO, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_SYSTEMMODAL,
        MB_YESNOCANCEL,
    };
    let action = if request.scope == "VIEW" {
        "Visualizar a tela (VIEW)"
    } else {
        "Controlar mouse e teclado (CONTROL)"
    };
    let message = format!("Pedido de suporte remoto\n\n{context}\n\nAPI: {origin}\nOperador (ID autenticado): {}\nDispositivo: {}\nAção solicitada: {action}\nPedido: {}\nVálido até: {}\n\nAprovar este pedido?\nSim = aprovar. Não ou Cancelar = recusar.\n\nAprovar não inicia captura ou controle. Confira o operador por canal confiável; o monitor exigirá autorização separada.", request.operator_id, request.device_id, request.id, request.expires_at);
    let message: Vec<u16> = message.encode_utf16().chain(Some(0)).collect();
    let title: Vec<u16> = "RemoteDesk — consentimento no computador acessado"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let answer = unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            message.as_ptr(),
            title.as_ptr(),
            MB_YESNOCANCEL | MB_DEFBUTTON2 | MB_ICONWARNING | MB_SYSTEMMODAL,
        )
    };
    match answer {
        IDYES => Ok(true),
        IDNO | IDCANCEL => Ok(false),
        _ => Err("Diálogo nativo indisponível; pedido não aprovado.".into()),
    }
}
#[cfg(not(windows))]
fn prompt(_: &Request, _: &str, _: &str) -> Result<bool, String> {
    Err("Consentimento local exige Windows.".into())
}

impl ConsentState {
    pub(crate) fn initialize_audit_storage(&self, root: std::path::PathBuf) -> Result<(), String> {
        self.native_audit.initialize(root)
    }
    pub(crate) async fn initialize_storage(&self, root: std::path::PathBuf) -> Result<(), String> {
        self.revocations.initialize(root)?;
        self.restore_blocks().await
    }
    async fn restore_blocks(&self) -> Result<(), String> {
        let mut records = self.revocations.all()?;
        records.sort_by_key(|(_, ack)| ack.is_some());
        let mut rows = self.rows.lock().await;
        rows.retain(|_, row| !row.stopped && row.deadline > Instant::now());
        for (record, ack) in records.into_iter().take(100) {
            if rows.len() >= 100 && !rows.contains_key(&record.request.id) {
                continue;
            }
            let status = match ack.as_deref() {
                Some("DENIED") => "DENIED",
                Some(_) => "REVOKED",
                None => "LOCAL_REVOKED_SYNC_PENDING",
            };
            rows.insert(
                record.request.id.clone(),
                Tracked {
                    entry: HostEntry {
                        request: record.request,
                        local_status: status.into(),
                        message: "Bloqueio persistente restaurado; nunca restaura aprovação local."
                            .into(),
                    },
                    origin: record.origin,
                    deadline: Instant::now(),
                    auth_deadline: Instant::now(),
                    stopped: true,
                },
            );
        }
        Ok(())
    }
    pub(crate) async fn reconcile(&self, auth: &PairingState) -> Result<(), String> {
        let credentials = auth.credentials().await?;
        let result =
            crate::revocation_sync::synchronize(&self.revocations, &credentials, None).await;
        self.restore_blocks().await?;
        result
    }
    pub(crate) async fn relay_binding(
        &self,
        auth: &PairingState,
        id: &str,
        credentials: &AgentCredentials,
    ) -> Result<Request, String> {
        self.revocations
            .ensure_clear(&credentials.origin, &credentials.device, Some(id))?;
        if !auth.current(credentials).await {
            return Err("Identidade do agente expirada ou alterada.".into());
        }
        let rows = self.rows.lock().await;
        let row = rows
            .get(id)
            .ok_or("Pedido sem aprovação local nesta execução do aplicativo.")?;
        if row.stopped
            || row.entry.local_status != "APPROVED_TRANSPORT_BLOCKED"
            || row.entry.request.status != "APPROVED"
            || row.origin != credentials.origin
            || row.entry.request.device_id != credentials.device
            || row.auth_deadline != credentials.expires
            || row.deadline <= Instant::now()
        {
            return Err(
                "Consentimento local não autoriza nem mesmo a sinalização deste pedido.".into(),
            );
        }
        Ok(row.entry.request.clone())
    }
    async fn snapshot(&self, auth: &PairingState) -> Vec<HostEntry> {
        let credentials = auth.credentials().await.ok();
        let mut rows = self.rows.lock().await;
        for row in rows.values_mut() {
            if row.stopped || row.entry.request.status == "DENIED" {
                continue;
            }
            if row.deadline <= Instant::now() {
                row.entry.local_status = "EXPIRED_BLOCKED".into();
            } else if credentials.as_ref().is_none_or(|c| {
                c.origin != row.origin
                    || c.device != row.entry.request.device_id
                    || c.expires != row.auth_deadline
            }) {
                row.entry.local_status = "IDENTITY_UNVERIFIED_BLOCKED".into();
            }
        }
        rows.values().map(|row| row.entry.clone()).collect()
    }
    async fn review<F, Fut>(&self, auth: &PairingState, id: &str, show: F) -> Result<(), String>
    where
        F: FnOnce(Request, String) -> Fut,
        Fut: std::future::Future<Output = Result<bool, String>>,
    {
        let credentials = auth.credentials().await?;
        self.revocations
            .ensure_clear(&credentials.origin, &credentials.device, Some(id))?;
        let request = pending(&credentials)
            .await?
            .into_iter()
            .find(|r| r.id == id)
            .ok_or("Pedido não está pendente para este agente.")?;
        let deadline = validate(&request, &credentials)?;
        {
            let rows = self.rows.lock().await;
            let row = rows
                .get(id)
                .ok_or("Atualize os pedidos antes de revisar.")?;
            if row.stopped
                || row.origin != credentials.origin
                || !same_request(&row.entry.request, &request)
            {
                return Err("Pedido bloqueado ou alterado. Não foi aprovado.".into());
            }
        }
        // The renderer provides only an ID; operator/action/decision come from API + native dialog.
        let approve = show(request.clone(), credentials.origin.clone()).await?;
        if !approve {
            let mut rows = self.rows.lock().await;
            let row = rows.get_mut(id).ok_or("Pedido local indisponível.")?;
            if row.stopped {
                return Err("Pedido já encerrado localmente.".into());
            }
            row.stopped = true;
            row.entry.local_status = "LOCAL_DENIED_SYNC_PENDING".into();
            row.entry.message = "Recusado localmente; confirmação da API pendente.".into();
            self.revocations
                .record(&credentials.origin, &request, "DENY")?;
        }
        if !auth.current(&credentials).await || Instant::now() >= deadline {
            return Err("Identidade ou pedido expirou durante o diálogo; não aprovado.".into());
        }
        {
            let rows = self.rows.lock().await;
            if rows.get(id).is_none_or(|r| {
                r.stopped && (approve || r.entry.local_status != "LOCAL_DENIED_SYNC_PENDING")
            }) {
                return Err("Pedido encerrado localmente durante o diálogo.".into());
            }
        }
        let decision = if approve { "APPROVE" } else { "DENY" };
        let result = decide(&credentials, &request, decision).await;
        let mut rows = self.rows.lock().await;
        let row = rows.get_mut(id).ok_or("Pedido local indisponível.")?;
        // Local stop wins even if a response arrives after it. Server sync may still be necessary.
        if row.stopped && (approve || row.entry.local_status != "LOCAL_DENIED_SYNC_PENDING") {
            return Err("Pedido bloqueado localmente; sincronize a revogação com a API.".into());
        }
        match result {
            Ok(request) => {
                if !approve {
                    let record = self
                        .revocations
                        .all()?
                        .into_iter()
                        .find(|(r, _)| {
                            r.origin == credentials.origin && same_request(&r.request, &request)
                        })
                        .ok_or("Recusa persistente não encontrada.")?
                        .0;
                    self.revocations.confirm(&record, "DENIED")?;
                }
                row.entry.request = request;
                row.entry.local_status = if approve {
                    "APPROVED_TRANSPORT_BLOCKED"
                } else {
                    "DENIED"
                }
                .into();
                row.entry.message =
                    "Decisão registrada pela API. O monitor ainda exige autorização local adicional no Windows.".into();
                Ok(())
            }
            Err(error) => {
                if approve {
                    row.entry.local_status = "UNKNOWN_BLOCKED".into();
                }
                row.entry.message = error.clone();
                Err(error)
            }
        }
    }
}

#[tauri::command]
pub async fn list_host_requests(
    auth: State<'_, PairingState>,
    state: State<'_, ConsentState>,
) -> Result<Vec<HostEntry>, String> {
    let _guard = state
        .operation
        .try_lock()
        .map_err(|_| "Há uma revisão de consentimento em andamento.")?;
    state.reconcile(&auth).await?;
    let credentials = auth.credentials().await?;
    let requests = pending(&credentials).await?;
    if !auth.current(&credentials).await {
        return Err("Identidade alterada durante a consulta.".into());
    }
    let mut rows = state.rows.lock().await;
    rows.retain(|_, r| {
        r.deadline > Instant::now()
            || (r.stopped && r.deadline + Duration::from_secs(300) > Instant::now())
    });
    for row in rows.values_mut().filter(|r| {
        r.origin == credentials.origin
            && r.entry.request.device_id == credentials.device
            && r.entry.local_status == "PENDING"
    }) {
        if !requests.iter().any(|r| same_request(&row.entry.request, r)) {
            row.entry.local_status = "UNKNOWN_BLOCKED".into();
            row.entry.message = "Pedido deixou de constar nos pendentes; não pode ser aprovado localmente sem nova consulta válida.".into();
        }
    }
    for request in requests {
        state.revocations.ensure_clear(
            &credentials.origin,
            &credentials.device,
            Some(&request.id),
        )?;
        let deadline = validate(&request, &credentials)?;
        if let Some(row) = rows.get_mut(&request.id) {
            if row.stopped {
                continue;
            }
            if row.origin != credentials.origin || !same_request(&row.entry.request, &request) {
                return Err("Pedido mudou de identidade/ação; bloqueado.".into());
            }
            row.auth_deadline = credentials.expires;
            row.entry.local_status = "PENDING".into();
        } else if rows.len() < 100 {
            rows.insert(
                request.id.clone(),
                Tracked {
                    entry: HostEntry {
                        request,
                        local_status: "PENDING".into(),
                        message: "Aguardando decisão no diálogo nativo.".into(),
                    },
                    origin: credentials.origin.clone(),
                    deadline,
                    auth_deadline: credentials.expires,
                    stopped: false,
                },
            );
        }
    }
    drop(rows);
    Ok(state.snapshot(&auth).await)
}

#[tauri::command]
pub async fn review_host_request(
    auth: State<'_, PairingState>,
    state: State<'_, ConsentState>,
    relay: State<'_, crate::relay_client::RelayState>,
    request_id: String,
) -> Result<Vec<HostEntry>, String> {
    let _guard = state
        .operation
        .try_lock()
        .map_err(|_| "Outra revisão está em andamento.")?;
    // An existing remote operator must never drive a new consent dialog.
    relay.stop_for_request(None);
    if !relay.io_idle() {
        return Err("Aguarde a liberação do driver anterior antes de revisar outro pedido.".into());
    }
    let credentials = auth.credentials().await?;
    let remote = crate::support_host::peer(&credentials, &request_id).await?;
    use base64::Engine;
    use sha2::{Digest, Sha256};
    let fingerprint = format!(
        "{:x}",
        Sha256::digest(
            base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(&remote.public_key)
                .map_err(|_| "Identidade inválida.")?
        )
    );
    let recurring = if remote.recurring_pending {
        "ATENÇÃO: ao aprovar, você também autoriza ESTE prestador a solicitar atendimentos futuros até revogar o vínculo. Todo atendimento continuará exigindo sua aprovação local. Não há acesso desassistido."
    } else {
        "Esta decisão vale somente para o pedido mostrado. Não há acesso desassistido."
    };
    let context = format!("Prestador: {}\nFingerprint SHA-256 do prestador (confira por canal independente):\n{}\n\n{}", remote.operator_name, fingerprint, recurring);
    state
        .review(&auth, &request_id, |request, origin| async move {
            tokio::task::spawn_blocking(move || prompt(&request, &origin, &context))
                .await
                .map_err(|_| "Falha no diálogo nativo.")?
        })
        .await?;
    Ok(state.snapshot(&auth).await)
}

#[tauri::command]
pub async fn revoke_host_request(
    auth: State<'_, PairingState>,
    state: State<'_, ConsentState>,
    relay: State<'_, crate::relay_client::RelayState>,
    request_id: String,
) -> Result<Vec<HostEntry>, String> {
    relay.stop_for_request(Some(&request_id));
    state.revoke(&auth, &request_id).await
}

#[tauri::command]
pub async fn reconcile_host_revocations(
    auth: State<'_, PairingState>,
    state: State<'_, ConsentState>,
) -> Result<Vec<HostEntry>, String> {
    let _guard = state
        .operation
        .try_lock()
        .map_err(|_| "Outra operação de consentimento está em andamento.")?;
    state.reconcile(&auth).await?;
    Ok(state.snapshot(&auth).await)
}

#[tauri::command]
pub async fn host_consent_status(
    auth: State<'_, PairingState>,
    state: State<'_, ConsentState>,
) -> Result<Vec<HostEntry>, String> {
    state.revocations.all()?;
    Ok(state.snapshot(&auth).await)
}

impl ConsentState {
    async fn revoke(
        &self,
        auth: &PairingState,
        request_id: &str,
    ) -> Result<Vec<HostEntry>, String> {
        // Do not wait for network or the review mutex to close locally.
        let (request, origin) = {
            let mut rows = self.rows.lock().await;
            let row = rows
                .get_mut(request_id)
                .ok_or("Pedido desconhecido localmente.")?;
            row.stopped = true;
            row.entry.local_status = "LOCAL_REVOKED_SYNC_PENDING".into();
            row.entry.message =
                "Bloqueado localmente. Revogação na API ainda não confirmada.".into();
            (row.entry.request.clone(), row.origin.clone())
        };
        self.revocations.record(&origin, &request, "REVOKE")?;
        let result = async {
            let credentials = auth.credentials().await?;
            if credentials.origin != origin || credentials.device != request.device_id {
                return Err("Autentique o agente original para sincronizar a revogação.".into());
            }
            decide(&credentials, &request, "REVOKE").await
        }
        .await;
        if let Some(row) = self.rows.lock().await.get_mut(request_id) {
            match result {
                Ok(request) => {
                    let record = self
                        .revocations
                        .all()?
                        .into_iter()
                        .find(|(r, _)| r.origin == origin && same_request(&r.request, &request))
                        .ok_or("Bloqueio persistente não encontrado.")?
                        .0;
                    self.revocations.confirm(&record, "REVOKED")?;
                    row.entry.request = request;
                    row.entry.local_status = "REVOKED".into();
                    row.entry.message = "Revogação confirmada pela API.".into();
                }
                Err(error) => {
                    row.entry.message = format!(
                        "Bloqueio local aplicado. Revogação remota não confirmada: {error}"
                    );
                }
            }
        }
        Ok(self.snapshot(auth).await)
    }
}
#[cfg(test)]
#[path = "host_consent_tests.rs"]
mod tests;
