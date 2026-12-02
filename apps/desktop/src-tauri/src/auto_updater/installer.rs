use super::{checked_metadata, fetch_metadata, update_key, valid_signature, OFFICIAL_ORIGIN};
use crate::{mcp_local::LocalMcp, relay_client::RelayState};
use rfd::{AsyncMessageDialog, MessageButtons, MessageDialogResult, MessageLevel};
use sha2::{Digest, Sha256};
use std::time::Duration;
use tauri::{AppHandle, Builder, Manager, Wry};
use tauri_plugin_updater::UpdaterExt;

#[derive(Default)]
struct Installation(tokio::sync::Mutex<()>);

pub(crate) fn configure(builder: Builder<Wry>) -> Builder<Wry> {
    match update_key() {
        Some(key) => builder
            .manage(Installation::default())
            .plugin(tauri_plugin_updater::Builder::new().pubkey(key).build()),
        None => builder,
    }
}

#[tauri::command]
pub async fn install_app_update(app: AppHandle, version: String) -> Result<bool, String> {
    let installation = app
        .try_state::<Installation>()
        .ok_or("Esta instalação não está configurada para atualizações assinadas.")?;
    let _pending = installation
        .0
        .try_lock()
        .map_err(|_| "Já há uma atualização em andamento.")?;
    let window = app
        .get_webview_window("main")
        .ok_or("Janela principal indisponível.")?;
    let relay = app.state::<RelayState>();
    relay.while_idle_for_update(|| Ok(()))?;
    let info = fetch_metadata(OFFICIAL_ORIGIN).await?;
    let signature = valid_signature(&info).map(str::to_owned);
    let metadata = checked_metadata(OFFICIAL_ORIGIN, env!("CARGO_PKG_VERSION"), info)?;
    if !metadata.can_install || metadata.latest_version != version {
        return Err(
            "A versão assinada selecionada mudou ou está indisponível. Verifique novamente.".into(),
        );
    }
    let update = app
        .updater_builder()
        .endpoints(vec![format!("{OFFICIAL_ORIGIN}/download/info").parse().expect("fixed update origin")])
        .and_then(|builder| builder.build())
        .and_then(|updater| updater.restore_update(serde_json::json!({
            "version": metadata.latest_version, "url": metadata.download_url, "signature": signature,
        })))
        .map_err(|_| "Não foi possível preparar a atualização assinada.")?
        .ok_or("Nenhuma versão mais recente disponível.")?;
    let confirm = AsyncMessageDialog::new()
        .set_parent(&window)
        .set_title("Atualizar Domus RemoteDesk")
        .set_description(format!(
            "Instalar a versão {version}? O RemoteDesk verificará a assinatura, encerrará o pareamento de diagnóstico e será reiniciado."
        ))
        .set_level(MessageLevel::Info)
        .set_buttons(MessageButtons::OkCancel)
        .show()
        .await;
    if confirm != MessageDialogResult::Ok {
        return Ok(false);
    }
    let size = metadata.size.ok_or("Tamanho do instalador ausente.")? as usize;
    let mut download = crate::agent_pairing::client()?
        .get(&metadata.download_url)
        .timeout(Duration::from_secs(120))
        .send()
        .await
        .map_err(|_| "Não foi possível baixar a atualização.")?;
    if !download.status().is_success()
        || download
            .content_length()
            .is_some_and(|length| length != size as u64)
    {
        return Err("O servidor não entregou o instalador esperado.".into());
    }
    let mut bytes = Vec::with_capacity(size);
    while let Some(chunk) = download
        .chunk()
        .await
        .map_err(|_| "O download foi interrompido.")?
    {
        if chunk.len() > size - bytes.len() {
            return Err("O tamanho do instalador mudou.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let hash = format!("{:x}", Sha256::digest(&bytes));
    if bytes.len() != size
        || !metadata
            .sha256
            .is_some_and(|digest| digest.eq_ignore_ascii_case(&hash))
    {
        return Err("O arquivo recebido não corresponde ao instalador publicado.".into());
    }
    update
        .verify(&bytes)
        .map_err(|_| "A assinatura do instalador não pôde ser verificada.")?;
    relay.while_idle_for_update(|| {
        app.state::<LocalMcp>().stop();
        update
            .install(bytes)
            .map_err(|_| "Não foi possível iniciar o instalador verificado.".into())
    })?;
    Ok(true)
}
