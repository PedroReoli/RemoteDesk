use crate::mcp_local::LocalMcp;
use serde::Deserialize;
use serde_json::json;
use std::io::Write;

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExportFormat {
    VsCode,
    ChatGpt,
}

fn vscode(url: &str) -> String {
    json!({
        "servers": { "remotedesk": {
            "type": "http",
            "url": url,
            "headers": { "X-RemoteDesk-Pairing": "${input:remotedesk-pairing}" }
        }},
        "inputs": [{
            "type": "promptString",
            "id": "remotedesk-pairing",
            "description": "Chave temporária do RemoteDesk",
            "password": true
        }]
    })
    .to_string()
}

#[tauri::command]
pub async fn export_mcp_file(
    format: ExportFormat,
    window: tauri::Window,
    state: tauri::State<'_, LocalMcp>,
) -> Result<bool, &'static str> {
    let (name, extension, contents) = match format {
        ExportFormat::VsCode => {
            let pairing = state.pairing().ok_or("Inicie o servidor MCP primeiro.")?;
            ("mcp.json", "json", vscode(&pairing.url))
        }
        ExportFormat::ChatGpt => (
            "parear-remotedesk.ps1",
            "ps1",
            include_str!("../../../../docs/mcp/parear-remotedesk.ps1").to_owned(),
        ),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = rfd::FileDialog::new()
            .set_parent(&window)
            .set_title("Salvar configuração MCP")
            .set_file_name(name)
            .add_filter(extension, &[extension])
            .save_file()
        else {
            return Ok(false);
        };
        if path.extension().and_then(|value| value.to_str()) != Some(extension) {
            return Err("Use a extensão indicada para este formato.");
        }
        let mut file = tempfile::NamedTempFile::new_in(path.parent().ok_or("Destino inválido.")?)
            .map_err(|_| "Não foi possível criar o arquivo na pasta escolhida.")?;
        file.write_all(contents.as_bytes())
            .map_err(|_| "Não foi possível gravar o arquivo.")?;
        file.persist_noclobber(path)
            .map_err(|_| "Não foi possível salvar. Escolha um nome de arquivo novo.")?;
        Ok(true)
    })
    .await
    .map_err(|_| "Não foi possível abrir a janela de exportação.")?
}

#[cfg(test)]
mod tests {
    #[test]
    fn vscode_export_prompts_for_auth_and_only_uses_the_local_url() {
        let url = "http://127.0.0.1:12345/mcp";
        let config: serde_json::Value = serde_json::from_str(&super::vscode(url)).unwrap();
        assert_eq!(config["servers"]["remotedesk"]["url"], url);
        assert_eq!(config["inputs"][0]["password"], true);
        assert_eq!(
            config["servers"]["remotedesk"]["headers"]["X-RemoteDesk-Pairing"],
            "${input:remotedesk-pairing}"
        );
    }
}
