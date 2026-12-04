use crate::mcp_agent_session::AgentSessionSnapshot;
use serde_json::{json, Value};

pub fn all_tools() -> Vec<Value> {
    let mut tools = vec![
        json!({
            "name": "remotedesk_status",
            "description": "Consulta versão, protocolo, transporte, estado da sessão e resumo das ferramentas prontas vs dependentes de consentimento/configuração.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_get_permissions",
            "description": "Diagnóstico granular de permissões, consentimento IO, workspaces autorizados, monitor selecionado e ferramentas prontas para execução.",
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
            "description": "Lista processos da sessão atual do usuário (sem argumentos/env). Quando autorizado, encerra ou reinicia apps permitidos após confirmação local.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": {
                    "action": { "type": "string", "enum": ["list", "terminate", "restart"], "default": "list" },
                    "pid": { "type": "integer", "minimum": 1 },
                    "filter": { "type": "string", "maxLength": 64 },
                    "offset": { "type": "integer", "minimum": 0, "default": 0 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 100, "default": 50 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_list_workspaces",
            "description": "Lista as pastas (workspaces) autorizadas pelo usuário e seu modo (somente leitura ou leitura/escrita).",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_list_directory",
            "description": "Lista arquivos e subpastas dentro de um workspace autorizado.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": {
                    "workspaceId": { "type": "string" },
                    "path": { "type": "string", "default": "", "maxLength": 260 },
                    "offset": { "type": "integer", "minimum": 0, "default": 0 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 200, "default": 50 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_read_file",
            "description": "Lê arquivos de texto/configuração permitidos no workspace autorizado e retorna versionToken (SHA-256).",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["path"],
                "properties": {
                    "workspaceId": { "type": "string" },
                    "path": { "type": "string", "minLength": 1, "maxLength": 260 },
                    "offset": { "type": "integer", "minimum": 0, "default": 0 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 65536, "default": 32768 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_write_file",
            "description": "Cria ou edita arquivos permitidos no workspace autorizado. Sobrescrita exige expectedHash e confirmação local.",
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["path", "content"],
                "properties": {
                    "workspaceId": { "type": "string" },
                    "path": { "type": "string", "minLength": 1, "maxLength": 260 },
                    "content": { "type": "string", "maxLength": 131072 },
                    "mode": { "type": "string", "enum": ["create", "overwrite"], "default": "create" },
                    "expectedHash": { "type": "string", "minLength": 64, "maxLength": 64 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_search_files",
            "description": "Pesquisa arquivos por nome dentro de um workspace autorizado.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["query"],
                "properties": {
                    "workspaceId": { "type": "string" },
                    "path": { "type": "string", "default": "", "maxLength": 260 },
                    "query": { "type": "string", "minLength": 1, "maxLength": 120 },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 100, "default": 50 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_apply_patch",
            "description": "Aplica substituição exata (find -> replace) em arquivo permitido com expectedHash e confirmação local.",
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["path", "find", "replace", "expectedHash"],
                "properties": {
                    "workspaceId": { "type": "string" },
                    "path": { "type": "string", "minLength": 1, "maxLength": 260 },
                    "find": { "type": "string", "minLength": 1 },
                    "replace": { "type": "string" },
                    "expectedHash": { "type": "string", "minLength": 64, "maxLength": 64 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_list_monitors",
            "description": "Lista os monitores disponíveis, dimensões, escala e quais estão autorizados.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_select_monitor",
            "description": "Seleciona um monitor para captura/controle. Monitor novo exige confirmação local.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["monitorId"],
                "properties": { "monitorId": { "type": "integer", "minimum": 0 } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_screenshot",
            "description": "Captura imagem JPEG do monitor autorizado e retorna frameId recente.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_capture_window",
            "description": "Captura imagem JPEG de uma janela específica (hwnd de remotedesk_list_windows).",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["hwnd"],
                "properties": { "hwnd": { "type": "integer" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_click",
            "description": "Clica em coordenadas (x, y) de um frameId recente no monitor autorizado.",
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
            "description": "Arrasta o mouse de (startX, startY) até (endX, endY) em um frameId recente.",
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
            "description": "Rola a roda do mouse na posição (x, y) de um frameId recente.",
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
            "description": "Digita texto (até 500 caracteres) na janela de destino em foco no monitor autorizado. Informe hwnd ou chame remotedesk_get_active_window antes da digitação.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["text"],
                "properties": {
                    "hwnd": { "type": "integer", "description": "Identificador da janela de destino. Se omitido, usa a última janela confirmada por remotedesk_get_active_window nesta sessão." },
                    "text": { "type": "string", "minLength": 1, "maxLength": 500 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_press_key",
            "description": "Envia tecla ou atalho à janela em foco no monitor autorizado. Use then para enviar até oito teclas no total em uma chamada. A execução para se houver entrada física local, mudança de foco ou de autorização. Para texto Unicode use remotedesk_type. Confirme o efeito no aplicativo.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["key"],
                "properties": {
                    "hwnd": { "type": "integer", "description": "Identificador da janela de destino. Se omitido, usa a última janela confirmada por remotedesk_get_active_window nesta sessão." },
                    "key": { "type": "string", "minLength": 1, "maxLength": 32 },
                    "then": { "type": "array", "maxItems": 7, "items": { "type": "string", "minLength": 1, "maxLength": 32 }, "description": "Teclas adicionais para a mesma janela, em ordem. Os modificadores se aplicam a cada tecla." },
                    "ctrl": { "type": "boolean", "default": false },
                    "alt": { "type": "boolean", "default": false },
                    "shift": { "type": "boolean", "default": false },
                    "meta": { "type": "boolean", "default": false }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_press_keys",
            "description": "Prefira esta ferramenta para várias teclas na mesma janela em foco. Exemplo de keys: [\"Escape\",\"8\",\"+\",\"2\",\"Enter\"]. Envie até oito teclas por chamada, com o HWND confirmado. A sequência para se mudar o foco, houver entrada física ou a autorização mudar. Confira keysSent e valide o efeito no aplicativo antes de repetir.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["hwnd", "keys"],
                "properties": {
                    "hwnd": { "type": "integer", "minimum": 1, "description": "Identificador da janela em foco." },
                    "keys": { "type": "array", "minItems": 1, "maxItems": 8, "items": { "type": "string", "minLength": 1, "maxLength": 32 } }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_list_apps",
            "description": "Lista os aplicativos permitidos no catálogo (notepad, calc, mspaint, explorer, chrome, msedge, firefox, brave, opera, code, wt, github_desktop).",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_execute",
            "description": "Executa operação fixa do catálogo: get_service_status, get_app_version, open_authorized_app, network_diagnostics ou disk_health_summary.",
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
        json!({
            "name": "remotedesk_list_windows",
            "description": "Lista janelas visíveis no Windows com hwnd, pid, título e geometria.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_get_active_window",
            "description": "Retorna a janela externa em foco e registra seu hwnd como destino para as próximas chamadas de teclado nesta sessão.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_focus_window",
            "description": "Solicita o foco de uma janela externa no monitor selecionado e confirma se o Windows ativou seu hwnd. Exige controle de entrada e respeita a pausa local.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["hwnd"],
                "properties": { "hwnd": { "type": "integer" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_minimize_window",
            "description": "Minimiza uma janela externa pelo hwnd.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["hwnd"],
                "properties": { "hwnd": { "type": "integer" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_maximize_window",
            "description": "Maximiza uma janela externa pelo hwnd.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["hwnd"],
                "properties": { "hwnd": { "type": "integer" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_move_window",
            "description": "Move e redimensiona uma janela externa dentro do monitor autorizado.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["hwnd", "x", "y", "width", "height"],
                "properties": {
                    "hwnd": { "type": "integer" },
                    "x": { "type": "integer" },
                    "y": { "type": "integer" },
                    "width": { "type": "integer", "minimum": 120 },
                    "height": { "type": "integer", "minimum": 80 }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_git_status",
            "description": "Executa git status somente leitura em um workspace autorizado.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": { "workspaceId": { "type": "string" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_git_history",
            "description": "Consulta até 30 commits do repositório no workspace autorizado e retorna hash curto, data e título.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {
                "workspaceId": { "type": "string" },
                "limit": { "type": "integer", "minimum": 1, "maximum": 30, "default": 10 }
            }, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_git_diff_summary",
            "description": "Lista arquivos rastreados alterados e contagens de linhas por arquivo no workspace autorizado. Use staged para consultar o índice.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": { "type": "object", "properties": {
                "workspaceId": { "type": "string" },
                "staged": { "type": "boolean", "default": false }
            }, "additionalProperties": false }
        }),
        json!({
            "name": "remotedesk_run_tests",
            "description": "Executa suíte de testes permitida (pnpm_test, pnpm_typecheck, npm_test, cargo_test) em um workspace autorizado.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["runner"],
                "properties": {
                    "workspaceId": { "type": "string" },
                    "runner": { "type": "string", "enum": ["pnpm_test", "pnpm_typecheck", "npm_test", "cargo_test"] }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_run_build",
            "description": "Executa build permitido (pnpm_build, npm_build, cargo_build) em um workspace autorizado.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["runner"],
                "properties": {
                    "workspaceId": { "type": "string" },
                    "runner": { "type": "string", "enum": ["pnpm_build", "npm_build", "cargo_build"] }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_browser_open",
            "description": "Abre uma URL http/https em nova aba do navegador isolado, no perfil temporário autorizado na sessão.",
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "openWorldHint": true },
            "inputSchema": {
                "type": "object",
                "required": ["url"],
                "properties": { "url": { "type": "string" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_browser_navigate",
            "description": "Navega para uma URL http/https na aba atual do navegador isolado autorizado na sessão.",
            "annotations": { "readOnlyHint": false, "openWorldHint": true },
            "inputSchema": {
                "type": "object",
                "required": ["url"],
                "properties": { "url": { "type": "string" }, "tabId": { "type": "string" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_browser_snapshot",
            "description": "Lista elementos interativos (links, botões, inputs) da página atual no navegador isolado.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": { "tabId": { "type": "string" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_browser_click",
            "description": "Clica em um seletor CSS na página atual do navegador isolado.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["selector"],
                "properties": { "selector": { "type": "string" }, "tabId": { "type": "string" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_browser_fill",
            "description": "Preenche um campo via seletor CSS na página atual do navegador isolado.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "required": ["selector", "value"],
                "properties": { "selector": { "type": "string" }, "value": { "type": "string" }, "tabId": { "type": "string" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_browser_scroll",
            "description": "Move a posição de leitura na aba do navegador isolado, sem clicar ou preencher campos.",
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": { "x": { "type": "integer", "default": 0 }, "y": { "type": "integer", "default": 400 }, "tabId": { "type": "string" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_browser_get_text",
            "description": "Obtém título, URL e texto visível da página atual no navegador isolado.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": { "tabId": { "type": "string" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_browser_close_tab",
            "description": "Fecha uma aba do navegador isolado.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": { "tabId": { "type": "string" } },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_pause_control",
            "description": "Pausa voluntariamente o controle operacional do agente (não afeta sessão OAuth) para aguardar o usuário.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_resume_control",
            "description": "Retoma uma pausa iniciada pelo próprio agente. Pausas humanas, de segurança ou revogações exigem aprovação local.",
            "annotations": { "readOnlyHint": false, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        }),
        json!({
            "name": "remotedesk_control_state",
            "description": "Consulta o estado operacional atual, origem de eventual pausa (AGENT_PAUSED, USER_PAUSED, HUMAN_PRIORITY_PAUSED, etc.) e se a retomada pelo agente é permitida.",
            "annotations": { "readOnlyHint": true, "openWorldHint": false },
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        }),
    ];
    for tool in &mut tools {
        let name = tool["name"].as_str().unwrap_or_default().to_owned();
        if crate::mcp_intent::requires_intent(&name) {
            if let Some(props) = tool["inputSchema"]["properties"].as_object_mut() {
                props.insert(
                    "intent".to_owned(),
                    json!({
                        "type": "string",
                        "minLength": 3,
                        "maxLength": 60,
                        "description": "Descreva a ação de forma objetiva, entre 15 e 45 caracteres (máx. 60), em uma única frase curta."
                    }),
                );
            }
            if let Some(req) = tool["inputSchema"]["required"].as_array_mut() {
                if !req.iter().any(|v| v.as_str() == Some("intent")) {
                    req.push(json!("intent"));
                }
            } else if let Some(schema) = tool["inputSchema"].as_object_mut() {
                schema.insert("required".to_owned(), json!(["intent"]));
            }
        }
    }
    tools
}

pub fn readiness_summary(snap: Option<&AgentSessionSnapshot>) -> Value {
    let total = all_tools().len();
    let Some(s) = snap.filter(|s| s.active) else {
        return json!({
            "registered": total, "announced": total,
            "authorized": 3, "ready": 3, "pendingConfig": 0, "blocked": 0, "ungranted": total - 3
        });
    };
    let p = s.permissions;
    let readable_workspace = !s.workspaces.is_empty() || s.authorized_dir.is_some();
    let writable_workspace = s.workspaces.iter().any(|workspace| !workspace.read_only)
        || (s.workspaces.is_empty() && s.authorized_dir.is_some());
    let monitor = s.selected_monitor.is_some();
    let input = p.screen_view && p.input_control;
    // Each row matches tools with the same permission and local configuration requirements.
    // Process management is an action of remotedesk_processes and does not add another tool.
    let groups = [
        (5, true, true, false), // status, permissions, control status, pause, resume
        (1, p.system_info, true, false),
        (1, p.processes_read, true, false),
        (1, p.files_read, true, false), // list_workspaces
        (3, p.files_read, readable_workspace, false),
        (2, p.files_write, writable_workspace, false),
        (2, p.screen_view, true, false), // list and select monitors
        (2, p.screen_view, monitor, false), // capture screen or window
        (7, input, monitor, s.control_paused), // mouse, teclado e foco de janela
        (2, p.execute_catalog, true, false), // list apps and execute
        (2, p.screen_view || p.execute_catalog, true, false), // list and inspect windows
        (3, p.execute_catalog || p.input_control, true, false),
        (1, p.execute_catalog || p.files_read, readable_workspace, false), // git status
        (2, p.files_read, readable_workspace, false), // git history and diff summary
        (2, p.execute_catalog, readable_workspace, false), // project tests and build
        (8, p.execute_catalog, true, false), // browser operations
    ];
    let mut authorized = 0;
    let mut ready = 0;
    let mut pending_config = 0;
    let mut blocked = 0;
    for (count, granted, configured, paused) in groups {
        if !granted { continue; }
        authorized += count;
        if paused { blocked += count; }
        else if !configured { pending_config += count; }
        else { ready += count; }
    }
    json!({
        "registered": total,
        "announced": total,
        "authorized": authorized,
        "ready": ready,
        "pendingConfig": pending_config,
        "blocked": blocked,
        "ungranted": total.saturating_sub(authorized)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_catalog_exposes_all_tools_with_valid_schemas() {
        let catalog = all_tools();
        assert_eq!(catalog.len(), 44);
        for t in &catalog {
            assert!(t["name"].as_str().is_some_and(|n| n.starts_with("remotedesk_")));
            assert_eq!(t["inputSchema"]["type"], "object");
        }
        let summary = readiness_summary(None);
        assert_eq!(summary["registered"], 44);
        assert_eq!(summary["ready"], 3);
    }
}
