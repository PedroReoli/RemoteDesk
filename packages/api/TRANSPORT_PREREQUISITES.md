# Pré-requisitos do transporte remoto

Existe um relay TCP/TLS experimental descrito em `SIGNALING_RELAY.md`, com clientes nativos de operador e agente e envelopes cifrados entre as pontas. O desktop possui uma ponte dedicada de JPEG e entrada condicionada ao handshake, prova de vida e segundo diálogo nativo por monitor; sua execução física ainda não foi validada entre computadores. A aprovação de `session_requests` continua sendo apenas uma declaração do agente e não comprova sozinha que o diálogo nativo foi exibido. As rotas legadas de sessão/MCP e o plano de dados estruturado do relay seguem bloqueados.

O módulo interno `src/services/transport-authorization.ts` oferece duas peças preparatórias:

- `checkTransportPrerequisites`: confere em transação o mesmo pedido aprovado e não expirado, operador ativo com papel adequado, concessão ativa para dispositivo e ação exatos e identidade do agente. Os IDs e prazos devem vir de JWTs cuja assinatura e tipo foram verificados individualmente; nunca aceitar esses dados do corpo do cliente. Falha de banco deve ser tratada como bloqueio.
- `startTransportMonitor`: faz uma verificação inicial, depois verificações sequenciais com intervalo máximo de um segundo e prazo máximo de dois segundos por verificação; chama o fechamento uma vez se a verificação falhar, lançar erro ou exceder o prazo. Não cria conexões, não intercepta mensagens nem cancela uma consulta de banco já em andamento. Chamar `stop()` na desconexão.

O polling não é revogação instantânea: existe uma janela de até aproximadamente três segundos mais o tempo de interrupção do canal. Para controle real são necessários bloqueio de cada ação/fluxo, sinalização de revogação imediata, limites de fila e fechamento de ambas as pontas em falha. Nenhum uso em produção deve se apoiar somente nesse monitor.

Contrato a integrar no host e no operador:

1. Estabelecer TLS autenticado com verificação do servidor e negociar um canal seguro entre os dois agentes; definir se o relay consegue ler a mídia e autenticar criptograficamente os pares, sem aceitar IDs fornecidos sem credencial.
2. Validar os dois JWTs, associar operador e agente ao pedido e verificar permissão para VIEW ou CONTROL. Confirmar consentimento no host por interface nativa confiável antes de abrir qualquer mídia ou entrada; o backend não consegue provar essa interação sozinho.
3. Vincular o monitor ao ciclo do canal, impedir dados enquanto a primeira checagem não terminar, revalidar cada ação e fechar transporte, captura e entrada em revogação, expiração, erro ou desconexão. O pedido e o token atual expiram em dois minutos; renovar com segurança ou estabelecer outro ciclo de autorização antes de uma sessão mais longa.
4. Testar duas máquinas, relay, mudança de rede, ordem de revogação, autenticação, perda de banco, saturação e consentimento nativo. Os testes atuais simulam banco e relógio e não comprovam essas garantias em rede ou PostgreSQL.
