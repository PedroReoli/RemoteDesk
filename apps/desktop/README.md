# Desktop RemoteDesk

Na raiz, instale com `pnpm install --frozen-lockfile` e execute `pnpm dev:desktop`
para o frontend web. Para o aplicativo nativo, use
`pnpm --filter @remotedesk/desktop tauri dev` (requer Rust, ferramentas C++ e WebView2).

Copie `.env.example` desta pasta para `.env.local` para configurar a URL pública
da API. Não coloque tokens ou chaves em `VITE_*`: essas variáveis entram no bundle.
O operador entra com e-mail e senha pela interface. A senha é removida do formulário
antes da chamada e o JWT devolvido pela API fica apenas em memória, sendo descartado
por “Encerrar sessão e limpar acesso”, no vencimento ou ao fechar o app. Ao vencer,
o desktop tenta fechar o canal nativo e remove a credencial mesmo quando esse
fechamento não pode ser confirmado, orientando a parada pela bandeja.
A API deve permitir `http://localhost:1420` durante desenvolvimento. No instalador
Windows Tauri 2 atual, a origem CORS do WebView é `http://tauri.localhost`; ela não
é a URL de destino da API, que deve continuar em HTTPS fora de localhost.

## Fluxos disponíveis

- Operador: login em `POST /api/v1/auth/login`, catálogo real e criação idempotente
  de pedido `VIEW`/`CONTROL` pela interface. O botão do relay só aparece depois
  de `GET /api/v1/session-requests/mine/:id` confirmar `APPROVED`; pedidos ativos
  também podem ser revogados pelo próprio operador. Ao atingir `expiresAt`, a
  interface trata o pedido como expirado e bloqueia o relay sem esperar outra chamada.
  Respostas sem os campos válidos ou vinculadas a outro dispositivo/ação são
  rejeitadas; a revogação só é confirmada quando a API devolve o mesmo ID como `REVOKED`.
- Catálogo: `GET /api/v1/devices/`, atualização e seleção do dispositivo.
  O cliente rejeita listas malformadas, IDs duplicados e campos essenciais com
  tipos incompatíveis antes de renderizar ou permitir uma solicitação.
- Pareamento Windows: convite e autenticação Ed25519 executados pelo Rust.
- Consentimento no host: consulta e decisão nativas dos pedidos persistentes da API.
- Relay TLS experimental: cliente nativo agente/operador para sinalização e envelopes
  cifrados da ponte dedicada. O renderer expõe apenas conexão com handshake mútuo
  e pin público remoto; os antigos comandos Tauri sem pin foram removidos.
- Bridge MCP: bloqueado no cliente, sem envio de comandos ou captura remota.
- Auditoria: consulta pelo ID do pedido próprio em
  `GET /api/v1/session-requests/mine/:id/audit` com Bearer de operador.
  A resposta registra pedido, abertura do transporte, handshake e encerramento
  observado pelo relay; não comprova início efetivo de mídia ou entrada. O cliente
  aceita no máximo os 100 eventos previstos pelo contrato e rejeita ação, motivo
  de encerramento, data ou ID de evento inválidos. O host também registra início e
  registra término do driver nativo com um vínculo idempotente. A intenção fica em
  um outbox DPAPI append-only antes do IO; falha de rede deixa pendência, reconciliada
  antes da próxima conexão do mesmo agente/origem. Corrupção ou pendência não reconciliável
  bloqueia outra sessão sem apagar a evidência. São eventos atestados pelo agente e
  não comprovam que a imagem chegou ao operador. Um término sem início confirmado
  vira `native:media_aborted`, sem alegar que captura ou entrada chegaram a iniciar.
  Em CONTROL,
  a API delimita atomicamente o intervalo de entrada habilitada, sem armazenar teclas,
  cliques ou o conteúdo digitado.
- Diagnóstico local: enumeração de monitores; prévia genérica permanece bloqueada.
- Tela/entrada experimental: ponte dedicada após handshake, prova de vida e diálogo
  Windows por monitor. Implementada, sem execução física validada; veja
  [NATIVE_IO_DESKTOP.md](./NATIVE_IO_DESKTOP.md).
- Segurança fora da janela: o ícone de bandeja permanece disponível para abrir o
  aplicativo, encerrar canal/IO e sair somente depois da limpeza do driver. O
  tooltip distingue canal, cifra, compartilhamento e ausência de sessão.

O antigo launcher exibia ID/senha fixos e chamava captura local ao “conectar” a um
ID remoto. A ponte experimental transmite quadros JPEG pelo canal cifrado e
revalida a sessão enquanto o canal está ativo. Captura e entrada físicas ainda
precisam ser validadas entre computadores.

## Pareamento e chave Windows

O administrador cadastra o dispositivo, concede VIEW e emite o convite pelos
contratos existentes da API. Entregue ID/token do convite por canal seguro;
o app não envia convites a outras pessoas. Na aba Pareamento, confira a origem
da API e o ID do dispositivo, clique em “Preparar e mostrar fingerprint local” e
compare o SHA-256 com o administrador por canal autenticado. Informe o convite e
confirme os dados também na janela nativa do Windows (a opção padrão é Não).
O Rust verifica novamente se o fingerprint corresponde à chave usada na prova;
divergência ou cancelamento impede o envio do convite.

O fingerprint é SHA-256 dos bytes SPKI DER da chave pública, em 64 caracteres
hexadecimais minúsculos. Ele é público; a chave privada permanece no Rust.
Esta confirmação é local: a API atual não vincula o convite previamente a um
fingerprint nem recebe um comprovante dessa comparação. Convite interceptado
ainda pode ser usado por outro agente; a entrega autenticada e a conferência
independente continuam necessárias. A confirmação não autoriza sessão remota.

O Rust gera uma chave Ed25519 usando o gerador aleatório do sistema operacional
e persiste somente a seed cifrada por DPAPI no diretório local do aplicativo,
em `agent-identity/<hash-da-origem>.dpapi`. É uma chave por instalação/usuário
Windows e origem da API; reabrir ou repetir a operação reutiliza a chave. A origem
normalizada também compõe a entropia DPAPI, evitando trocar arquivos entre origens.
Falhas de leitura/cifra não substituem a chave existente. Nenhuma chave privada
ou comando genérico de assinatura é disponibilizado por IPC.
Para evitar leitura parcial durante inicializações simultâneas, o ciphertext é
escrito e sincronizado em arquivo temporário no mesmo diretório e publicado sem
sobrescrever uma identidade existente. Leitura é limitada a 16 KiB e rejeita arquivo
vazio/corrompido. Temporários normais são removidos; uma queda do processo pode
deixar um temporário cifrado, sem substituir a identidade final.

DPAPI usa o usuário atual, sem `CRYPTPROTECT_LOCAL_MACHINE`. Isso protege o arquivo
em repouso; não protege contra código malicioso executado como o mesmo usuário,
administrador ou comprometimento do processo. Trocar/resetar credenciais Windows
ou perder o perfil pode exigir revogar a identidade e parear novamente. A chave
é preservada por “Limpar autenticação local”; essa ação descarta o token do processo,
não revoga a identidade no servidor. Revogação é feita pelo administrador na API.
Referência: [CryptProtectData — Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata).

O processo nativo aceita o convite em `/api/v1/agent-pairing/accept`, assina exatamente
`remotedesk-pair:v1:<invitationId>:<token>:<publicKey>` e envia a chave pública SPKI
DER e a assinatura em base64url sem padding. A emissão do desafio usa
`POST /api/v1/agent-auth/challenge` com `deviceId`, `timestamp` Unix em milissegundos,
`clientNonce` aleatório novo de 32 bytes em base64url e assinatura Ed25519 de
`remotedesk-agent-challenge:v1:<deviceId>:<timestamp>:<clientNonce>`. Sincronize o
relógio Windows: a API tolera diferença de até 30 segundos e rejeita nonce repetido.
Não há retry automático com a mesma prova. Recebido o desafio, o Rust assina
`remotedesk-agent-auth:v1:<deviceId>:<challengeId>:<nonce>`, verifica em
`/api/v1/agent-auth/verify` e confirma `/api/v1/agent-auth/me`. O bearer retornado
fica apenas na memória nativa por até 120 segundos, com descarte na expiração,
limpeza manual, nova autenticação ou encerramento do processo. A interface recebe
somente ID/status/validade/fingerprint; o token do convite é apagado do campo antes do IPC.

O endpoint de aceite retorna somente `status`, sem dispositivo. Por isso o app
também autentica o ID informado antes de confirmar a identidade. Se o aceite tiver
sido consumido e a confirmação falhar, confira o ID e use “Verificar identidade
existente” antes de pedir outro convite. Não há retry automático de convites.

TLS usa a validação padrão do Windows, sem ignorar certificados. Redirecionamentos
e proxies não são usados. HTTP loopback é aceito apenas em builds de desenvolvimento; release exige
HTTPS. A origem não aceita caminhos, query, fragmento ou credenciais embutidas.
Não há renovação automática ou monitoramento contínuo de revogação: o status é
uma verificação pontual e nunca libera sessões, captura ou entrada remota.

## Consentimento no host

Após autenticar o agente na aba Pareamento, abra “Consentimento no host” e consulte
os pedidos da API. O Rust usa exclusivamente seu bearer de agente para
`GET /api/v1/session-requests/pending`; a interface não recebe esse token nem
informa API/dispositivo/operador para tomar uma decisão. A consulta à API é manual;
o indicador global lê somente o estado local do processo a cada dois segundos.

Ao revisar um pedido, o Rust o consulta novamente e confere ID, dispositivo,
operador, ação e prazo. A janela nativa exibe a origem da API, o ID autenticado do
operador (o contrato não fornece nome), a ação VIEW/CONTROL, o pedido e seu prazo.
Sim aprova; Não ou Cancelar recusa; o padrão é Não. O renderer passa somente o ID
do pedido: não existe argumento IPC para escolher APPROVE. Após o diálogo, o Rust
revalida prazo, autenticação e encerramento local antes de enviar a decisão em
`POST /api/v1/session-requests/:id/decision`. A resposta deve corresponder ao mesmo
pedido/operador/dispositivo/ação/prazo. Nenhuma decisão libera captura ou controle.

“Encerrar e revogar pedido” primeiro marca o bloqueio em memória nativa, sem
esperar rede ou o mutex da revisão. Depois envia REVOKE. Recusa também bloqueia
localmente antes da confirmação da API. Se a sincronização falhar, a interface
mostra recusa/revogação pendente e permite tentar revogar novamente. Uma resposta
tardia de aprovação não remove o bloqueio local. Pedidos encerrados localmente
não podem ser reaprovados; é necessário um novo pedido.

O indicador da janela principal e o tooltip da bandeja distinguem aprovação registrada com transporte
bloqueado, identidade não verificada, expiração e sincronização pendente. A sessão
nativa possui estado próprio quando a ponte dedicada está ativa. O token expira em até dois minutos e não é
renovado automaticamente; autentique novamente e consulte pendências quando
necessário. A API revalida a concessão na decisão e o relay revalida o pedido
durante a conexão, mas a revogação não é instantânea.

A interface mantém até 100 pedidos em memória. Recusas e revogações também gravam
bloqueios duráveis cifrados por DPAPI, descritos abaixo. Reiniciar nunca restaura
aprovação. Sem conectividade não é possível garantir a gravação imediata da decisão
no servidor. Esses limites restringem a ponte experimental e impedem tratá-la como
sessão operacional de longa duração.

## Bloqueios persistentes e reconciliação

Antes de enviar DENY/REVOKE à API, o host grava uma intenção imutável no diretório
local do aplicativo, `host-revocations/<hash>.intent`. O conteúdo inclui origem,
dispositivo, operador, pedido, scope e prazo; não inclui bearer nem chave privada.
DPAPI protege e autentica o conteúdo para o usuário Windows, com contexto próprio.
O ciphertext completo é sincronizado em temporário e publicado sem sobrescrita.
A confirmação terminal fica em arquivo `.ack`, também cifrado e imutável.

Ao reabrir, o aplicativo restaura bloqueios, jamais aprovações. Consultar pedidos,
reconciliar manualmente ou iniciar relay obriga a reler o armazenamento. Pendências
do mesmo servidor/dispositivo impedem novas conexões até a API confirmar o
encerramento. O host usa REVOKE com sua identidade atual; o operador só reconcilia
pedidos próprios usando `/mine/:id/revoke`. Ele não pode limpar pendências de outro
operador: nesse caso, autentique o agente original e reconcilie pela aba do host.

O contrato atual retorna 409/CONFLICT para REVOKE de um pedido já terminal ou
expirado, após verificar identidade e vínculo. Somente esse código, nessa rota,
é aceito como confirmação de encerramento/expiração; não é exibido como uma nova
revogação. 401, 403, 404, conflitos desconhecidos, timeout e respostas incompatíveis
mantêm a pendência. São processados até 16 registros por rodada, com timeout de
dois segundos por chamada. Repita “Reconciliar bloqueios persistentes” se necessário.

Mesmo depois de reconciliado, o ID bloqueado permanece impedido localmente; outro
acesso exige novo pedido e novo consentimento. Não apagamos tombstones por relógio
local ou por reinício. O armazenamento limita leitura de cada arquivo a 16 KiB e
falha fechado antes de 4096 registros; capacidade esgotada, corrupção ou falha de
gravação negam novas aprovações/conexões. Não há limpeza automática: manutenção e
retenção precisam de procedimento autorizado. A verificação durante um canal usa
índice nativo; uma nova conexão relê os arquivos. Não há coordenação instantânea
entre várias instâncias do aplicativo.

Falha física de disco ou perda do perfil Windows não permite garantir persistência;
um erro de armazenamento é apresentado e bloqueia a execução atual. DPAPI não
protege contra comprometimento do mesmo usuário/administrador nem restauração
externa de um backup antigo. Não remova os arquivos para contornar o bloqueio.
O servidor continua responsável por autorização, expiração e auditoria.

Os comandos genéricos de captura e entrada continuam bloqueados. Aprovar um
pedido ou receber `ready` não habilita esses comandos. A ponte dedicada exige
identidade verificada, canal cifrado e confirmação nativa do monitor. Consulte
[Tela e entrada nativas](./NATIVE_IO_DESKTOP.md).

## Relay TLS experimental

O contrato do servidor está em `packages/api/SIGNALING_RELAY.md`. Habilite o relay
no servidor e configure seu certificado conforme esse documento. No desktop, abra
“Relay TLS”, informe o pedido aprovado e a porta (padrão 3002). O hostname vem da
origem da API, nunca de um destino arbitrário. Não há fallback TCP em claro,
WebSocket, certificado ignorado ou raiz de confiança configurável pela interface.
TLS 1.2 ou superior valida certificado/hostname com o trust store do Windows.

No papel agente, a conexão exige identidade nativa válida e consentimento aprovado
no diálogo desta execução. Dispositivo, operador e scope vêm do registro aprovado
e são conferidos novamente durante o canal. No papel operador, autentique-se na aba
**Dispositivos** ou **Auditoria** e crie ou selecione o pedido; não há campo manual
de JWT. O Rust recebe a credencial mantida em memória, consulta o pedido próprio em
`/api/v1/session-requests/mine/:id` e deriva a identidade/scope da resposta da API.
O JWT fica somente na memória do canal nativo, sem logs ou persistência. No relay,
ambas as pontas são verificadas pelo servidor e vinculadas ao mesmo pedido.
O operador pode revogar o pedido diretamente nessa tela; o desktop tenta primeiro
fechar o canal local e ainda envia a revogação à API caso esse fechamento falhe.

O primeiro `ready` significa apenas que o relay aceitou as duas pontas. A ponte
dedicada só fica disponível depois do handshake mútuo, confirmação cifrada,
prova de vida e autorização local adicional do monitor. A interface também aceita
textos diagnósticos offer/answer/ice, que são opacos e não iniciam WebRTC. Os
envelopes reservados de quadros JPEG e entrada são produzidos e consumidos apenas
pelo processo nativo, não pelo renderer. TLS termina no relay, mas o conteúdo da
ponte dedicada recebe uma camada cifrada entre clientes; isso continua experimental
e não substitui a conferência independente das identidades.

O cliente limita sinais comuns a 8 KiB e envelopes cifrados reconhecidos a 32 KiB,
com linha TLS de 40 KiB, fila de oito sinais e taxa de 20 mensagens por segundo por
direção. Excesso, protocolo inválido ou papel incorreto
encerra o canal. Há timeout de conexão TLS de cinco segundos, de escrita/checagem
de dois segundos, 15 segundos para aguardar o outro peer e 30 segundos sem receber
mensagens. Não há retry nem reconexão automática. Pedido/credencial vencidos fecham
o canal. O host confere consentimento e identidade a cada 200 ms e antes do envio;
o servidor revalida as duas pontas por mensagem e por seu monitor de revogação.

“Fechar canal local” cancela o socket. Revogar o pedido no host sinaliza fechamento
do relay antes da chamada HTTP; limpar autenticação nativa e fechar a janela também
solicitam fechamento. O relay fecha a outra ponta quando vê desconexão/revogação.
Isso não garante que um pacote já enviado deixe de chegar nem revogação remota
instantânea. O papel operador depende da revalidação do relay, além do prazo local.
Fechar a sinalização não revoga o pedido da API: use a revogação apropriada.
Trocar de aba não encerra o canal; use o botão de fechamento ou feche o aplicativo.
Os comandos genéricos de captura/injeção continuam fora do IPC registrado; MCP
continua bloqueado. A ponte dedicada exige as condições de NATIVE_IO_DESKTOP.md.

## Validação

`pnpm --filter @remotedesk/desktop test` executa testes de componentes e serviços
com HTTP/IPC simulados; isso não é E2E real. `pnpm build:desktop` verifica TypeScript
e gera o frontend. O NSIS `0.1.0` anterior teve instalação limpa e inicialização validadas
em uma conta Windows local autorizada: abriu sem sessão, mostrou captura bloqueada e
fechar a janela ocultou o processo na bandeja. Isso não validou atualização, saída
pelo menu da bandeja, captura/entrada física, API/PostgreSQL reais ou comunicação
entre dois computadores; detalhes em [ATUALIZACAO-WINDOWS.md](../../docs/ATUALIZACAO-WINDOWS.md).

Em 14/11/2026, o binário `release` recompilado do worktree atual também foi aberto
diretamente e inspecionado na interface nativa. Dispositivos, captura local,
pareamento, consentimento, relay e identidade do operador renderizaram; as ações que
exigem convite, autenticação ou autorização permaneceram desabilitadas. Marcar o
consentimento da prévia não liberou a captura, e fechar a janela manteve o processo
oculto como esperado. Essa inspeção não instalou o NSIS recém-gerado, não forneceu
credenciais e não chamou API/relay.

`cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib agent_`
testa DPAPI real do usuário Windows em arquivos temporários próprios, persistência
da chave, inicialização concorrente, contexto da cifra, provas Ed25519 e fluxo HTTP contra servidor local
simulado. Os temporários são removidos pelos testes. Isso não valida PostgreSQL,
TLS de produção, o IPC no aplicativo instalado nem uma conexão entre computadores.
A janela nativa de confirmação precisa de aceite/cancelamento manual no aplicativo
instalado; os testes não clicam nem simulam aprovação nessa janela.

`cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib host_consent`
testa decisões do núcleo nativo com HTTP local e resposta do diálogo substituídos
por fixtures: aprovação, recusa, pedido alterado, dispositivo errado, prazo,
autenticação removida, bloqueio durante revisão e revogação confirmada/pendente.
Isso não comprova clique humano, IPC na aplicação instalada ou integração com
PostgreSQL/API reais. Aprovação do pedido não inicia captura nem entrada: o host
ainda precisa do diálogo específico de monitor e da conexão cifrada viva.

`cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib relay_wire -- --test-threads=1`
executa rede TLS real entre o cliente Rust e o relay de produção importado pelo
fixture Node 24 em `src-tauri/tests/relay_fixture.mjs`. O peer Node é a outra ponta.
Banco e verificação de tokens usam fixtures, sem PostgreSQL/JWT de produção.
Testa troca offer/answer nos dois papéis, certificado não confiável, hostname,
identidade e scope incorretos, fechamento local, revogação, expiração e limite de
linha. OpenSSL precisa estar no PATH ou no Git for Windows. Certificados/chaves
temporários são privados ao teste; a raiz é adicionada apenas ao conector do teste,
sem modificar confiança do Windows. Os subprocessos e arquivos são encerrados e
removidos. Esses testes não validam UI/IPC instalado, diálogo humano, JWT/banco real,
infraestrutura de produção ou dois computadores físicos.

`cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib revocation_store -- --test-threads=1`
valida DPAPI/arquivos reais em diretórios temporários próprios: recusa/revogação
restaurada em uma nova instância, confirmação durável, perda de confirmação,
concorrência, corrupção e armazenamento indisponível. A reconciliação usa HTTP
local simulado para sucesso, 409/CONFLICT, conflito desconhecido, 401, 500 e perda
de comunicação; verifica também a rota de proprietário do operador. Nenhum teste
apaga arquivos de aplicação existentes. Isso não valida reinício do Windows,
falha elétrica, aplicativo instalado ou API/PostgreSQL reais.

A preparação offline de JPEG, entrada e renderização está documentada em
[`DATA_PLANE_DESKTOP.md`](./DATA_PLANE_DESKTOP.md). O caminho dedicado posterior
está em [NATIVE_IO_DESKTOP.md](./NATIVE_IO_DESKTOP.md).

A aba Identidade do operador usa login nativo, chave Ed25519 protegida por DPAPI,
rotação versionada e revogação com bloqueio local persistente. Contrato, recuperação
de pendências e limites em [OPERATOR_IDENTITY_DESKTOP.md](./OPERATOR_IDENTITY_DESKTOP.md).

O handshake experimental do relay agora tem cliente nativo nos dois papéis e
verificação adicional da assinatura remota contra uma chave pública conferida
por canal independente. Uso, envelope interoperável e limites estão em
[MUTUAL_HANDSHAKE_DESKTOP.md](./MUTUAL_HANDSHAKE_DESKTOP.md). Sozinho não autoriza IO.

O transporte cifrado experimental e os codecs agora estão ligados no processo
nativo, com confirmação de chaves e teste de duas pontas Rust. Formato em
[ENCRYPTED_TRANSPORT_DESKTOP.md](./ENCRYPTED_TRANSPORT_DESKTOP.md). A nova ponte
de monitor consentido, renderer e entrada é descrita em
[NATIVE_IO_DESKTOP.md](./NATIVE_IO_DESKTOP.md); a suíte integrada usa dispositivo
artificial, enquanto cinco testes opt-in separados exercitam captura física, frame
cifrado, movimento no-op e clique/digitação locais no driver real. Eles não comprovam
o fluxo instalado nem comunicação entre duas máquinas.
