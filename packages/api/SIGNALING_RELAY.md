# Relay TLS de sinalização

O relay experimental retransmite mensagens de sinalização entre um operador e um agente autenticados. Os clientes nativos também usam esse canal para encaminhar envelopes cifrados. A captura, a execução de entrada e a confirmação humana ocorrem nas pontas. O plano de dados estruturado descrito em `SESSION_DATA_PLANE.md` é exclusivo de testes.

O relay fica desligado por padrão. Na execução direta da API, configure `SIGNALING_RELAY_ENABLED=true`, `SIGNALING_TLS_CERT_PATH`, `SIGNALING_TLS_KEY_PATH` e, opcionalmente, `SIGNALING_PORT` (padrão 3002). `SIGNALING_LISTEN_HOST` aceita somente um IP explícito e usa `127.0.0.1` por padrão; exponha outra interface apenas com firewall/rede protegida revisados. No Compose, o processo escuta em `0.0.0.0` **dentro do container**, enquanto a publicação no host continua vinculada ao `SIGNALING_BIND_ADDRESS` IPv4 protegido. Os arquivos devem conter certificado e chave PEM válidos. O servidor exige TLS 1.2 ou superior e o cliente verifica o certificado e o hostname. TLS termina no relay, que pode ler a sinalização externa. Os clientes cifram os quadros e eventos de entrada antes de encaminhá-los.

Conecte por TCP/TLS e envie JSON UTF-8 delimitado por `\n`, uma linha por mensagem. Em até cinco segundos, envie o primeiro pacote:

```json
{"type":"join","role":"operator","token":"JWT_DO_OPERADOR","requestId":"ID_DO_PEDIDO","scope":"VIEW"}
```

O host envia o mesmo formato com `role: "agent"` e seu JWT de agente. `scope` deve coincidir com o pedido (`VIEW` ou `CONTROL`). Os tokens são verificados pelo servidor, não vão na URL e não devem ser registrados em logs. Cada pedido admite um operador e um agente; ambos recebem `{"type":"ready"}` somente após a revalidação do pedido aprovado, prazo, identidade, conta e concessão. O relay fecha a conexão inválida sem revelar detalhes; a desconexão de uma ponta encerra a outra.

Depois de `ready`, as pontas devem completar o handshake de `EXPERIMENTAL_MUTUAL_PROOF.md`; apenas a prova de par vinculada ao desafio é encaminhada antes de `handshake-verified`. Após isso, o operador pode enviar `{"type":"signal","kind":"offer","payload":"..."}` e o agente pode enviar `kind: "answer"`; ambos podem enviar `kind: "ice"`. O destino recebe o mesmo objeto de sinalização. O relay não interpreta SDP nem ICE. Sinais comuns têm limite de 8 KiB; somente envelopes `remotedesk-cipher:v1` em `ice` podem chegar a 32 KiB. Cada linha aceita até 40 KiB, cada socket até 256 KiB enfileirados e cada ponta continua limitada a 20 mensagens por segundo. Há limite global de 200 conexões e de oito conexões TLS ainda não autenticadas por endereço remoto, cinco segundos para entrada, 15 segundos aguardando a outra ponta e 30 segundos de inatividade. O Compose também exige bind em uma interface IPv4 específica. Esses limites não substituem firewall nem mitigação distribuída. `ready` e sinalização não autorizam captura ou controle.

O monitor revalida as garantias em intervalos de até um segundo com timeout de dois segundos e encerra as pontas em revogação, falha ou expiração. Cada mensagem também é revalidada antes do encaminhamento. Não há garantia de revogação instantânea ou de que um pacote não seja entregue se a revogação ocorrer logo após sua checagem. Tokens e pedidos expiram; renovar com segurança exige reconectar com nova autorização. Não usar esse canal para dados sensíveis ou controle real até existir vinculação criptográfica dos pares, consentimento nativo verificável, garantia de fechamento imediato e testes completos.

O processo emite logs estruturados de aceitação/rejeição de conexão, sala pronta,
handshake verificado e fechamento. Os eventos contêm somente tipo, motivo controlado
e contagens de sockets/salas, sem token, IP, identidade, chave ou conteúdo. Consulte
`OPERATIONS.md`; o ambiente ainda precisa coletar, reter e alertar esses logs.

O contrato TCP/TLS fica fora do OpenAPI HTTP. O cliente nativo valida certificado e hostname no Windows. A ponte experimental transmite envelopes cifrados entre os pares sobre a sinalização opaca. O relay termina o TLS e encaminha esses envelopes, cuja cifra é tratada pelo desktop. O plano de dados estruturado da API continua reservado aos testes. Consulte [Tela e entrada nativas](../../apps/desktop/NATIVE_IO_DESKTOP.md). Os testes locais usam certificados temporários e exigem OpenSSL. A CI também testa o handshake com PostgreSQL isolado. A operação entre dois computadores ainda precisa ser demonstrada.
