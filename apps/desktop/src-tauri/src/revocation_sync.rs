use crate::{
    agent_pairing::{client, response, AgentCredentials},
    host_consent::{same_request, Request},
    revocation_store::RevocationStore,
};

pub async fn synchronize(
    store: &RevocationStore,
    credentials: &AgentCredentials,
    operator: Option<&str>,
) -> Result<(), String> {
    store.refresh()?;
    let pending: Vec<_> = store
        .all()?
        .into_iter()
        .filter(|(r, ack)| {
            ack.is_none()
                && r.origin == credentials.origin
                && r.request.device_id == credentials.device
        })
        .collect();
    for (record, _) in pending.iter().take(16) {
        if operator.is_some_and(|op| op != record.request.operator_id) {
            return Err(
                "Há bloqueios de outro operador. Reconcilie com a identidade original do host."
                    .into(),
            );
        }
        let resolution = tokio::time::timeout(std::time::Duration::from_secs(2), async {
            let mut url =
                reqwest::Url::parse(&credentials.origin).map_err(|_| "Origem inválida.")?;
            {
                let mut path = url.path_segments_mut().map_err(|_| "Origem inválida.")?;
                path.extend(["api", "v1", "session-requests"]);
                if operator.is_some() {
                    path.extend(["mine", &record.request.id, "revoke"]);
                } else {
                    path.extend([record.request.id.as_str(), "decision"]);
                }
            }
            let mut call = client()?.post(url).bearer_auth(credentials.token.as_str());
            if operator.is_none() {
                call = call.json(&serde_json::json!({ "decision": "REVOKE" }));
            }
            let reply = call
                .send()
                .await
                .map_err(|_| "Revogação offline não reconciliada: API indisponível.")?;
            // Under the current REVOKE contract, 409/CONFLICT means this authenticated
            // device/owner's request is already terminal or expired, not still approvable.
            if reply.status().as_u16() == 409 {
                #[derive(serde::Deserialize)]
                struct Conflict {
                    code: String,
                }
                let conflict = response_conflict(reply).await?;
                let conflict: Conflict = serde_json::from_value(conflict)
                    .map_err(|_| "Conflito sem confirmação confiável.")?;
                if conflict.code != "CONFLICT" {
                    return Err("Conflito não confirmado pelo contrato de revogação.".into());
                }
                return Ok::<&'static str, String>("SERVER_CLOSED_OR_EXPIRED");
            }
            let result: Request = response(reply).await?;
            if !same_request(&record.request, &result)
                || !matches!(result.status.as_str(), "REVOKED" | "EXPIRED")
            {
                return Err("Reconciliação não corresponde ao pedido bloqueado.".into());
            }
            Ok(if result.status == "REVOKED" {
                "REVOKED"
            } else {
                "SERVER_CLOSED_OR_EXPIRED"
            })
        })
        .await
        .map_err(|_| "Timeout de reconciliação; reconexão negada.")??;
        store.confirm(record, resolution)?;
    }
    store.ensure_clear(&credentials.origin, &credentials.device, None)
}

async fn response_conflict(mut response: reqwest::Response) -> Result<serde_json::Value, String> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Conflito ilegível.")? {
        if bytes.len() + chunk.len() > 16384 {
            return Err("Resposta de conflito excedeu o limite.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| "Conflito não confirmado.".into())
}
