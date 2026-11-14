# Pedidos de sessão: contrato do agente

Essas rotas registram solicitações e decisões; não estabelecem transporte nem habilitam captura ou controle. `APPROVED` significa somente que o agente autenticado enviou essa decisão, não que o aplicativo mostrou um diálogo ou que o controle remoto está autorizado.

- Operador autenticado: `POST /api/v1/session-requests/` com `{ "deviceId": "...", "scope": "VIEW" | "CONTROL" }`. O operador é extraído do JWT. A concessão correspondente, conta, dispositivo e identidade do agente devem estar ativos. O pedido vence em dois minutos.
- Agente autenticado: `GET /api/v1/session-requests/pending` lista até 50 pedidos pendentes e não expirados do próprio dispositivo, com identificador do operador e escopo.
- Agente autenticado: `POST /api/v1/session-requests/{id}/decision` com `{ "decision": "APPROVE" | "DENY" | "REVOKE" }`. A identidade do agente é revalidada sob bloqueio do dispositivo; aprovação e recusa revalidam conta e concessão. Somente um resultado concorrente pode alterar o estado. Erros: 401 identidade inválida; 403 concessão indisponível; 404 pedido não pertence ao dispositivo; 409 decisão já feita ou expirada.
- Operador: `GET /api/v1/session-requests/mine/{id}` lê somente seus pedidos e `POST /api/v1/session-requests/mine/{id}/revoke` revoga pedido pendente ou aprovado. Pedidos pendentes ou aprovados após o prazo aparecem como `EXPIRED`.
- Operador: `GET /api/v1/session-requests/mine/{id}/audit` devolve até 100 eventos do próprio pedido, sem divulgar IP ou payload; não é uma auditoria de transporte.

Na criação, `Idempotency-Key` opcional aceita 16 a 128 caracteres ASCII de letras, números, ponto, sublinhado, til ou hífen. O armazenamento é vinculado ao operador, ao endpoint e ao corpo, e compartilha a transação com a criação e auditoria. Uma repetição devolve o mesmo pedido pendente com `x-idempotent-replayed: true` somente após revalidar autorização; corpo diferente ou pedido fechado/expirado retorna 409. A chave é retida por até 24 horas e pode ser reutilizada após esse prazo. As demais mutações continuam bloqueando esse cabeçalho com 503.

As mutações e os eventos de auditoria são transacionais; falha na auditoria impede a alteração. A revogação de grant posterior à aprovação não altera automaticamente o registro. Antes de habilitar transporte, a implementação precisa revalidar continuamente identidade, conta, grant, prazo e consentimento; cancelar transporte e entrada imediatamente em revogação, desconexão ou erro; e testar corrida com PostgreSQL e duas máquinas.

O desktop ainda precisa mostrar os dados do pedido em interface local confiável, confirmar o ato explícito do usuário, oferecer recusa e revogação locais e fazer as chamadas nativamente. O backend não consegue comprovar sozinho que um humano viu ou aprovou esse diálogo. TLS e entrega segura de credenciais continuam necessários. As rotas de sessão, captura e controle permanecem bloqueadas.
