# Relay TLS de sinalização

No processo normal este serviço experimental retransmite apenas mensagens textuais de sinalização entre um operador e um agente pareados. Não captura ou transmite tela, não executa mouse/teclado e não confirma consentimento humano. Há um plano de dados isolado para testes descrito em `SESSION_DATA_PLANE.md`, não habilitado na aplicação. A aprovação de pedido é uma declaração do agente; mantenha captura e controle bloqueados até comprovar o diálogo nativo e as garantias de transporte.

O relay fica desligado por padrão. Na execução direta da API, configure `SIGNALING_RELAY_ENABLED=true`, `SIGNALING_TLS_CERT_PATH`, `SIGNALING_TLS_KEY_PATH` e, opcionalmente, `SIGNALING_PORT` (padrão 3002). Os arquivos devem conter certificado e chave PEM válidos; o processo precisa de acesso privado à chave. O servidor exige TLS 1.2 ou superior, inclusive em desenvolvimento; não aceita HTTP, WebSocket ou cabeçalhos de proxy para simular TLS. O cliente deve verificar o certificado e o nome do servidor; use um certificado confiável na implantação. TLS termina no relay: o servidor pode ler a sinalização; não há criptografia ponta a ponta de mídia implementada.

Conecte por TCP/TLS e envie JSON UTF-8 delimitado por `\n`, uma linha por mensagem. Em até cinco segundos, envie o primeiro pacote:

```json
{"type":"join","role":"operator","token":"JWT_DO_OPERADOR","requestId":"ID_DO_PEDIDO","scope":"VIEW"}
```

O host envia o mesmo formato com `role: "agent"` e seu JWT de agente. `scope` deve coincidir com o pedido (`VIEW` ou `CONTROL`). Os tokens são verificados pelo servidor, não vão na URL e não devem ser registrados em logs. Cada pedido admite um operador e um agente; ambos recebem `{"type":"ready"}` somente após a revalidação do pedido aprovado, prazo, identidade, conta e concessão. O relay fecha a conexão inválida sem revelar detalhes; a desconexão de uma ponta encerra a outra.

Depois de `ready`, as pontas devem completar o handshake de `EXPERIMENTAL_MUTUAL_PROOF.md`; apenas a prova de par vinculada ao desafio é encaminhada antes de `handshake-verified`. Após isso, o operador pode enviar `{"type":"signal","kind":"offer","payload":"..."}` e o agente pode enviar `kind: "answer"`; ambos podem enviar `kind: "ice"`. O destino recebe o mesmo objeto de sinalização. O relay não interpreta SDP nem ICE. O limite é 8 KiB para `payload`, 16 KiB por linha, 64 KiB de dados enfileirados e 20 mensagens por segundo por ponta. Há limite global de 200 conexões, cinco segundos para entrada, 15 segundos aguardando a outra ponta e 30 segundos de inatividade. `ready` e sinalização não autorizam captura ou controle.

O monitor revalida as garantias em intervalos de até um segundo com timeout de dois segundos e encerra as pontas em revogação, falha ou expiração. Cada mensagem também é revalidada antes do encaminhamento. Não há garantia de revogação instantânea ou de que um pacote não seja entregue se a revogação ocorrer logo após sua checagem. Tokens e pedidos expiram; renovar com segurança exige reconectar com nova autorização. Não usar esse canal para dados sensíveis ou controle real até existir vinculação criptográfica dos pares, consentimento nativo verificável, garantia de fechamento imediato e testes completos.

O contrato é TCP/TLS, portanto não aparece no OpenAPI HTTP. O desktop ainda precisa implementar o cliente TLS nativo, verificar certificado/hostname e integrar o estado ao ciclo de autorização. Os testes locais usam dois clientes TLS e um certificado temporário; não comprovam operação entre computadores ou com banco real. Testes exigem o executável OpenSSL disponível no PATH ou no Git for Windows.
