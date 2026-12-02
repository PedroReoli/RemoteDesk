use crate::mcp_agent_session::AgentPermissions;
use serde_json::{json, Value};

pub fn all_tools() -> Vec<Value> {
    vec![
        json!({
            "name": "remotedesk_status",
            "description": "Consulta a versão do RemoteDesk, estado da conexão MCP, protocolo e contagem de ferramentas autorizadas na sessão.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_system_info",
            "description": "Informa versão do Windows e do app, arquitetura, núcleos de CPU, memória RAM e capacidade dos discos fixos. Omite seriais e credenciais.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_processes",
            "description": "Lista processos da sessão atual do usuário (sem argumentos ou variáveis de ambiente). Quando autorizado, pode encerrar ou reiniciar aplicativos da lista permitida após confirmação local.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": {
                    "action": { "type": "string", "enum": ["list", "terminate", "restart"], "default": "list", "description": "Ação: 'list' (padrão), 'terminate' ou 'restart'." },
                    "pid": { "type": "integer", "minimum": 1, "description": "PID do processo (obrigatório para terminate/restart)." },
                    "filter": { "type": "string", "maxLength": 64, "description": "Filtro opcional por nome do processo (ex.: 'notepad')." },
                    "offset": { "type": "integer", "minimum": 0, "default": 0 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 100, "default": 50 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_list_directory",
            "description": "Lista arquivos e subpastas dentro da pasta autorizada localmente pelo usuário. Exemplo: {\"path\": \"logs\", \"limit\": 50}.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "default": "", "maxLength": 260, "description": "Caminho relativo à pasta autorizada (vazio ou '.' para a raiz)." },
                    "offset": { "type": "integer", "minimum": 0, "default": 0 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_read_file",
            "description": "Lê arquivos de texto/configuração permitidos na pasta autorizada (máx. 1 MiB, 64 KiB por chamada). Retorna versionToken (SHA-256) para edição segura. Bloqueia credenciais e links.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "path": { "type": "string", "minLength": 1, "maxLength": 260, "description": "Caminho relativo do arquivo (ex.: 'config/app.json')." },
                    "offset": { "type": "integer", "minimum": 0, "default": 0 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 65536, "default": 32768 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_write_file",
            "description": "Cria ou edita arquivos permitidos na pasta autorizada (máx. 128 KiB). Para sobrescrever, exige expectedHash obtido em remotedesk_read_file e confirmação local no Windows.",
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["path", "content"],
                "properties": {
                    "path": { "type": "string", "minLength": 1, "maxLength": 260 },
                    "content": { "type": "string", "maxLength": 131072 },
                    "mode": { "type": "string", "enum": ["create", "overwrite"], "default": "create" },
                    "expectedHash": { "type": "string", "minLength": 64, "maxLength": 64, "description": "SHA-256 (versionToken) da leitura anterior para detectar edição concorrente." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_list_monitors",
            "description": "Lista os monitores disponíveis, dimensões, escala e quais estão autorizados na sessão atual.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_select_monitor",
            "description": "Seleciona um monitor para captura/controle. Se o monitor ainda não foi aprovado pelo usuário, solicita nova confirmação local no Windows.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["monitorId"],
                "properties": {
                    "monitorId": { "type": "integer", "minimum": 0, "description": "ID do monitor obtido via remotedesk_list_monitors." }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_screenshot",
            "description": "Captura uma imagem do monitor autorizado (máx. 1 captura a cada 500ms, sem persistir em disco). Retorna frameId e dimensões da imagem para uso em cliques.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_click",
            "description": "Clica em coordenadas (x, y) de um frameId recente (até 30s) no monitor autorizado.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["frameId", "x", "y"],
                "properties": {
                    "frameId": { "type": "string", "minLength": 4 },
                    "x": { "type": "number", "minimum": 0 },
                    "y": { "type": "number", "minimum": 0 },
                    "button": { "type": "string", "enum": ["left", "right", "middle"], "default": "left" },
                    "doubleClick": { "type": "boolean", "default": false }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_drag",
            "description": "Arrasta o mouse de (startX, startY) até (endX, endY) usando coordenadas de um frameId recente.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["frameId", "startX", "startY", "endX", "endY"],
                "properties": {
                    "frameId": { "type": "string", "minLength": 4 },
                    "startX": { "type": "number", "minimum": 0 },
                    "startY": { "type": "number", "minimum": 0 },
                    "endX": { "type": "number", "minimum": 0 },
                    "endY": { "type": "number", "minimum": 0 },
                    "button": { "type": "string", "enum": ["left", "right", "middle"], "default": "left" }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_scroll",
            "description": "Rola a roda do mouse na posição (x, y) de um frameId recente. Cliques de rolagem limitados a [-15, 15].",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["frameId", "x", "y"],
                "properties": {
                    "frameId": { "type": "string", "minLength": 4 },
                    "x": { "type": "number", "minimum": 0 },
                    "y": { "type": "number", "minimum": 0 },
                    "deltaX": { "type": "number", "minimum": -15, "maximum": 15, "default": 0 },
                    "deltaY": { "type": "number", "minimum": -15, "maximum": 15, "default": 0 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_type",
            "description": "Digita texto (máx. 500 caracteres) na janela em foco contida no monitor autorizado. Bloqueado em área de trabalho segura e janelas elevadas (UAC).",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["text"],
                "properties": {
                    "text": { "type": "string", "minLength": 1, "maxLength": 500 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_press_key",
            "description": "Envia uma tecla ou atalho permitido (ex.: 'Enter', 'Tab', 'Escape', 'c' com ctrl=true) na janela em foco.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["key"],
                "properties": {
                    "key": { "type": "string", "minLength": 1, "maxLength": 32 },
                    "ctrl": { "type": "boolean", "default": false },
                    "alt": { "type": "boolean", "default": false },
                    "shift": { "type": "boolean", "default": false },
                    "meta": { "type": "boolean", "default": false }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_execute",
            "description": "Executa operação administrativa fixa do catálogo aprovado: get_service_status(serviceName), get_app_version(appId), open_authorized_app(appId), network_diagnostics(hostname) ou disk_health_summary().",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["operationId"],
                "properties": {
                    "operationId": {
                        "type": "string",
                        "enum": ["get_service_status", "get_app_version", "open_authorized_app", "network_diagnostics", "disk_health_summary"]
                    },
                    "args": {
                        "type": "object",
                        "default": {},
                        "properties": {
                            "serviceName": { "type": "string", "maxLength": 64 },
                            "appId": { "type": "string", "maxLength": 32 },
                            "hostname": { "type": "string", "maxLength": 128 }
                        },
                        "additionalProperties": false
                    }
                },
                "additionalProperties": false
            }
        }),
    ]
}

pub fn authorized_tool_count(perms: AgentPermissions) -> usize {
    let mut count = 1; // remotedesk_status
    if perms.system_info {
        count += 1;
    }
    if perms.processes_read {
        count += 1;
    }
    if perms.files_read {
        count += 2;
    }
    if perms.files_write {
        count += 1;
    }
    if perms.screen_view {
        count += 3;
    }
    if perms.screen_view && perms.input_control {
        count += 5;
    }
    if perms.execute_catalog {
        count += 1;
    }
    count
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_catalog_exposes_all_15_tools_and_counts_authorized() {
        let catalog = all_tools();
        assert_eq!(catalog.len(), 15);
        assert_eq!(authorized_tool_count(AgentPermissions::default()), 1);
        assert_eq!(
            authorized_tool_count(AgentPermissions {
                system_info: true,
                processes_read: true,
                processes_manage: true,
                files_read: true,
                files_write: true,
                screen_view: true,
                input_control: true,
                execute_catalog: true,
            }),
            15
        );
    }
}
