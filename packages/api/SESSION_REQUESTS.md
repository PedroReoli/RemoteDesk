# Pedidos de sessão: contrato do agente

Essas rotas registram solicitações e decisões; não estabelecem transporte nem habilitam captura ou controle. `APPROVED` significa somente que o agente autenticado enviou essa decisão, não que o aplicativo mostrou um diálogo ou que o controle remoto está autorizado.

- Operador autenticado: `POST /api/v1/session-requests/` com `{ "deviceId": "...", "scope": "VIEW" | "CONTROL" }`. O operador é extraído do JWT. A concessão correspondente, conta, dispositivo e identidade do agente devem estar ativos. O pedido vence em dois minutos.
- Agente autenticado: `GET /api/v1/session-requests/pending` lista até 50 pedidos pendentes e não expirados do próprio dispositivo, com identificador do operador e escopo.
- Agente autenticado: `POST /api/v1/session-requests/{id}/decision` com `{ "decision": "APPROVE" | "DENY" | "REVOKE" }`. A identidade do agente é revalidada sob bloqueio do dispositivo; aprovação e recusa revalidam conta e concessão. Somente um resultado concorrente pode alterar o estado. Erros: 401 identidade inválida; 403 concessão indisponível; 404 pedido não pertence ao dispositivo; 409 decisão já feita ou expirada.
- Operador: `GET /api/v1/session-requests/mine/{id}` lê somente seus pedidos e `POST /api/v1/session-requests/mine/{id}/revoke` revoga pedido pendente ou aprovado. Pedidos pendentes ou aprovados após o prazo aparecem como `EXPIRED`.
- Operador: `GET /api/v1/session-requests/mine/{id}/audit` devolve até 100 eventos do próprio pedido, sem divulgar IP ou payload. `transport:opened` indica que as duas credenciais passaram pela verificação inicial, `transport:handshake` registra a prova mútua e `transport:closed` registra o motivo observado (`authorization_lost`, `idle_timeout`, `peer_disconnected`, `protocol_error` ou `relay_shutdown`). Esses eventos não comprovam que mídia ou entrada começaram. Se o banco estiver indisponível durante a queda, o relay fecha o canal de forma fail-closed, mas pode não persistir o evento final.

Na criação, `Idempotency-Key` opcional aceita 16 a 128 caracteres ASCII de letras, números, ponto, sublinhado, til ou hífen. O armazenamento é vinculado ao operador, ao endpoint e ao corpo, e compartilha a transação com a criação e auditoria. Uma repetição devolve o mesmo pedido pendente com `x-idempotent-replayed: true` somente após revalidar autorização; corpo diferente ou pedido fechado/expirado retorna 409. A chave é retida por até 24 horas e pode ser reutilizada após esse prazo. As demais mutações continuam bloqueando esse cabeçalho com 503.

As mutações e os eventos de auditoria são transacionais. Revogar uma concessão encerra os pedidos pendentes e aprovados do mesmo dispositivo, operador e escopo. Cada revogação aparece na auditoria do pedido. Uma nova concessão exige um novo pedido e consentimento. O relay verifica revogação periodicamente, portanto o encerramento remoto não é instantâneo. A interrupção de captura e entrada ainda exige validação entre dois computadores.

O desktop apresenta os pedidos e registra a decisão por diálogo nativo. A API recebe a declaração autenticada do agente. A ponte experimental exige uma segunda confirmação local por monitor, descrita em [Tela e entrada nativas](../../apps/desktop/NATIVE_IO_DESKTOP.md). As rotas legadas de sessão e MCP permanecem bloqueadas.

Depois que o driver nativo inicia, o host envia `MEDIA_STARTED` para
`POST /api/v1/session-requests/:id/native-events`. O servidor exige agente válido,
pedido aprovado e vigente, concessão ativa e vínculo exato de VIEW/CONTROL. Um
`sessionId` aleatório vincula o término ao mesmo início e torna reenvios
idempotentes. `MEDIA_STOPPED` pode ser aceito depois do pedido expirar ou ser
revogado, mas ainda exige credencial válida do agente. Em CONTROL, a mesma transação
do início grava `native:input_enabled` e a do término grava
`native:input_disabled`, delimitando o período autorizado sem registrar conteúdo,
teclas ou cliques. Esses eventos são declarações do processo nativo, não prova
independente de que quadros ou ações chegaram à outra ponta.

Se `MEDIA_STOPPED` chega para uma intenção durável sem `MEDIA_STARTED` confirmado,
a API grava somente `native:media_aborted` e devolve a resolução `NOT_STARTED`.
Isso permite reconciliar uma resposta perdida sem alegar que mídia ou entrada foram
habilitadas. Replays preservam a resolução original; início posterior, estado parcial
de CONTROL ou reutilização do `sessionId` com outro vínculo retornam conflito.
O primeiro evento nativo também vincula o pedido a um único `sessionId`. Outro ciclo,
inclusive após aborto ou encerramento, exige novo pedido e novo consentimento; isso
impede usar um pedido aprovado como fonte ilimitada de registros de auditoria.
