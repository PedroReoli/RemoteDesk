# Continuidade para futuras IAs

Atualizado em 26/11/2026. Este arquivo é um mapa curto. Confirme tudo no checkout.

## UX, segurança e GitHub Actions — 26/11/2026

- `a263502` corrige os alvos do tutorial, mantém a orientação escrita quando
  o controle está indisponível, permite reiniciar e devolve o foco ao botão
  que abriu a ajuda. O contador do convite deixou de atualizar uma região
  anunciada pelo leitor de tela a cada segundo.
- `f081c22` limita o download anunciado ao endpoint da origem configurada,
  exige SHA-256 válido para anunciar versão nova e remove a execução do instalador
  por IPC. Publicador e SHA-256 devem ser conferidos antes da instalação.
- `48516bc` atualiza `cookie` para 0.18.3 e `url` para 2.5.9. A auditoria
  RustSec passou de duas vulnerabilidades registradas para zero. Permanecem
  três avisos transitivos em `chrono`, `proc-macro-error` e `glib`.
- Validação local passou com 115 testes de desktop, 86 de API com PostgreSQL
  descartável, 108 unitários e 14 de integração Rust. Cinco testes físicos
  ficaram ignorados. No Edge, o tutorial foi percorrido em 1024×768, 900×600
  e 768×600 com foco e movimento reduzido verificados.
- O GitHub Actions foi desativado nas configurações de `PedroReoli/RemoteDesk`
  a pedido do proprietário. A fila e as execuções em andamento estavam vazias.
  A configuração também desabilita disparos manuais. A reativação fica em
  Settings → Actions → General no GitHub.
- O aceite do aplicativo instalado ainda requer leitor de tela no Windows e
  teste entre dois computadores autorizados. A assinatura Authenticode do
  instalador e a conferência operacional do bind e firewall do relay seguem
  pendentes.

## Inicialização Windows — 18/11/2026

- `1677de5` remove encerramento automático por taskkill e exclusão de cache do
  launcher. Dev/preview têm perfis separados; PID não é prova de janela visível.
- `e72ccc1` despacha armazenamento/DPAPI para worker, fora do setup da UI. O gate
  StartupState impede IPC de identidade/conexão/IO até ambos os stores estarem
  carregados; falha bloqueia o gate. StartupBoundary aguarda antes de montar o app.
- Marcadores fixos `[startup]` distinguem runtime/WebView, setup, bandeja, proteção
  e navegação, sem payloads ou identidades. Guia: `INICIALIZACAO-WINDOWS.md`.
- Fonte local do Tauri cria janelas antes de executar nosso setup: não atribuir
  automaticamente HWND ausente ao block_on. Não houve execução visual/Playwright;
  a causa exata relatada e a visibilidade real da janela continuam sem confirmação.
- Passaram 95 frontend, 108 unitários Rust, 14 adversariais debug e oito Ops;
  cinco físicos ficaram ignorados. Build, typecheck, lint, fmt/Clippy, bundle,
  capability/CSP, versões/linhas e diff passaram. Happy DOM imprimiu AbortError de
  teardown de fetch; a suíte terminou com zero testes reprovados.
- NSIS reconstruído, não executado/instalado, `NotSigned`, SHA-256
  `D5660264B8D1B5C73F80FD32A20D2884A7E692011580BD5125A439AD352CEA70`.
  Este é o hash local mais recente; hashes abaixo são de candidatos anteriores.
- Arquivos err.txt/out.txt preexistentes preservados sem commit. Nenhum processo
  foi finalizado, perfil apagado, migration aplicada ou serviço publicado nesta rodada.

## Jornada simplificada por código — estado mais recente

- Commits: `9453863` (API/migration), `e3553d6` (Rust) e `4966333` (interface).
  O entrypoint usa `SupportApp.tsx`; `App.tsx` é compatibilidade avançada, não a
  navegação padrão. Guia vigente: `SUPORTE-SIMPLIFICADO.md`.
- Padrão: Receber suporte sem conta. Configurações habilita modo prestador e
  mostra Prestar suporte/Computadores autorizados. Identidade do prestador é
  preparada no primeiro login; não se rotaciona chave de outro Windows automaticamente.
- Códigos de uso único/convites recorrentes duram dez minutos. Recorrência só vira
  autorização durável após aprovação nativa, é ligada a conta/chave e é revogável.
  Não há acesso desassistido ou restauração de consentimento ao reiniciar.
- A jornada usa HTTP nativo, resolve a dependência de CORS do Vite sem ampliar a
  configuração da VPS e mantém credencial de host apenas em Rust. Identidades antigas
  são preservadas; a identidade autocadastrada usa subpasta própria.
- Validação sem Playwright e sem abrir app: 91 frontend, 71 API com PostgreSQL
  isolado (incluindo integrações), nove database, 14 shared, cinco Ops, 103 unitários
  Rust e 14 adversariais. Os cinco físicos seguiram ignorados. Os adversariais
  passaram em release porque o binário debug existente estava em uso; não foi fechado.
- Typecheck/build, lint, bundle sem galeria, capability/CSP, notices, deploy mínimo,
  versão/linhas, rustfmt/Clippy e diff passaram. Migration aplicada em banco separado;
  diff entre o banco isolado migrado e o schema Prisma não detectou diferença.
- Novo NSIS `0.1.1`, gerado sem executar/instalar, `NotSigned`, SHA-256
  `E7FF8DAC137ADF964535D28119B75346440B8BA9610D834CD8696533513DF471`.
  Hashes nas rodadas abaixo são históricos e foram substituídos por este candidato.
- API/banco principais NÃO atualizados nesta rodada. A nova jornada precisa da
  migration `20261117000000_support_codes` e de deploy autorizado da API. A migration
  permite empresa nula em hosts novos; não usar rollback destrutivo ou downgrade
  de API sem revisão. Procedimento em `../packages/api/SUPPORT_CODES.md`.
- Teste visual, instalação, CI do novo commit e teste físico entre computadores
  permanecem não executados. Prazos curtos de pedido/credencial/lease do piloto
  foram preservados; recorrência não produz sessões ilimitadas.

As rodadas abaixo descrevem o estado anterior ao novo fluxo.

## Rodada de usabilidade em 17/11/2026

- `b20b1b2` separa Design System do aplicativo, inclusive em desenvolvimento.
  Ops [8] inicia apenas a galeria web em 1421; Ops [1] inicia Tauri + Vite em 1420.
- `caef4e1` acrescenta orientação por papel, API publicada como destino padrão,
  foco no título na navegação e diagnóstico de sinalização recolhido.
- Revisão e backlog: `REVISAO-USABILIDADE-2026-11-17.md`. Sequência para testar:
  `ROTEIRO-TESTES-APLICACAO.md`. UI inspecionada no navegador; não houve sessão
  instalada entre dois computadores nem validação física nesta rodada.
- O preflight da VPS para a origem de desenvolvimento retornou CORS do instalador
  (`http://tauri.localhost`), incompatível com Vite (`http://localhost:1420`).
  Para piloto usar instalador; para desenvolvimento preparar API/banco isolados
  com origem exata. Não contornar por wildcard ou desativação de TLS.
- Novo NSIS de teste gerado após as mudanças, ainda `NotSigned`, não instalado:
  SHA-256 `B24CA01FB6972BB62C172C3235465368EA723203E1D69364D393031BF6A4EC3F`.
  O hash de 14/11 abaixo é histórico e não corresponde a esse artefato.
- API e relay foram configurados na rodada operacional anterior, conforme
  `DEPLOY-VPS-HOSTINGER.md`. O backlog anterior de implantação abaixo é histórico;
  configuração publicada não substitui backup/restauração e aceite remoto.

O restante deste mapa registra a rodada de 14/11 e deve ser lido com essas
atualizações e com a evidência do checkout escolhido.

Os arquivos `RELATORIO-*.md` da raiz são registros históricos, não backlog. Seus
próprios avisos apontam de volta para este mapa, para `TEST_READY.md` e, quando
aplicável, para a revisão de segurança vigente.

## Estado comprovado

- Candidato local `0.1.1`, com manifests consistentes e NSIS `currentUser` sem
  downgrade. O instalador local continua sem Authenticode; o workflow possui caminho
  manual fail-closed para assinar e verificar publicador/timestamp quando o
  certificado real for configurado.
- O checkout atual gerou novamente o NSIS após o hardening de capability/CSP. O
  instalador `Domus RemoteDesk_0.1.1_x64-setup.exe` tem SHA-256
  `6C33CF586BD74C8C4B7981318728462E5D5C58B0F074802C0BE8204163AB5DC8`; executável
  e instalador foram confirmados como `NotSigned`, conforme esperado. Este artefato
  novo não foi instalado nem aberto para não interromper o computador em uso.
- Upgrade local autorizado de `0.1.0` para `0.1.1` passou com código zero. Registro e
  binário instalado mostraram `0.1.1`; 197 arquivos locais mantiveram o mesmo digest.
- Interface reconstruída no padrão shadcn/ui com Radix, CVA, Tailwind e Lucide. O
  shell, linha de confiança e todas as áreas principais foram inspecionados no
  binário release e no aplicativo instalado.
- Primitivas compartilhadas têm entrada canônica em `components/ui`; a galeria
  `Design System` existe em desenvolvimento e é eliminada do build público.
  `pnpm check:bundle` verifica o artefato compilado e é gate da CI Windows.
- Controles não dependem mais de estilos globais concorrentes: Button, Input,
  Select, Checkbox e Label concentram aparência, foco e estado desabilitado. A tela
  principal anuncia a operação em curso por `aria-busy`/status, orienta vazios e
  mostra horários de auditoria legíveis preservando o timestamp original. Pedidos
  exibem escopo/estado em português, com badges semânticos e validade localizada.
- Identidade do operador e relay também deixaram de expor estados internos em inglês.
  Ambos usam badges semânticos e listas descritivas responsivas; IDs, destino e tipo
  de sinal permanecem visíveis somente como diagnóstico. Os contratos nativos não
  foram alterados.
- Pedidos no host exibem estado local em badge, permissão e identificadores em lista
  descritiva, e validade localizada com o timestamp original preservado. Decisão,
  revogação e bloqueio nativos não mudaram.
- Frontend: 87 testes e typecheck aprovados. API: 61 testes aprovados e oito
  integrações PostgreSQL ignoradas por ausência do ambiente isolado. Database tem
  nove testes de backup/restauração e shared tem 14 testes de contratos aprovados.
- Protótipos inacessíveis de helpdesk e Computer Use foram removidos junto com 12
  testes que cobriam somente esses componentes mortos. O cliente MCP fail-closed e
  seus testes permanecem; nenhuma funcionalidade acessível foi removida.
- O lint não é mais simulado: ESLint 10 cobre JavaScript/TypeScript, hooks React e
  proíbe `any` explícito no TypeScript de produção, sem aceitar warnings. O gate
  roda localmente e em `database.yml`.
- Rust: 114 testes automatizados aprovados (100 unitários e 14 adversariais); cinco
  testes físicos opt-in permaneceram ignorados nesta rodada. Os 14 adversariais
  também fazem parte do gate Windows da CI. Os testes físicos já haviam sido
  executados individualmente neste Windows e passado antes destas mudanças.
- `cargo fmt --check` e Clippy para todos os targets, com warnings como erro, passam
  localmente e agora são gates do workflow Windows.
- O host agora expõe quadros enfileirados, descartes por backpressure e bytes de
  payload; o canvas já mede FPS, p95 e jank. O perfil nativo tenta 640 px e 4 FPS,
  com fallback por orçamento. Envelopes cifrados aceitam 32 KiB, mas a taxa continua
  em 20 mensagens/s e cada mensagem revalida autorização. Não trate isso como
  desempenho de produção sem medir carga, revogação e fluidez no piloto.
- Revisão de segurança concluída: início de IO agora aguarda `MEDIA_STARTED`, troca
  de identidade é bloqueada por auditoria pendente e confirmações são arquivadas
  com DPAPI fora da fila ativa. Veja `docs/SECURITY-REVIEW-2026-11-14.md`.
- Histórico MCP não guarda argumentos digitados, é limitado a 50 itens, é limpo na
  troca de dispositivo e descarta respostas atrasadas. Cliente e API usam
  `Cache-Control: no-store` para dados autenticados.
- Todas as dependências Node passaram em `pnpm audit`: zero vulnerabilidades
  conhecidas. JWT aceita somente HS256, não reutiliza cache de claims e exige segredo
  de produção com pelo menos 32 caracteres. A CI também audita todas as dependências,
  não apenas as de produção.
- Vitest 5.1.0, Happy DOM 21.0.4 e o override corrigido de `minimatch` removeram os
  achados da cadeia de desenvolvimento. `pnpm audit` e a auditoria restrita a
  produção terminam sem vulnerabilidades conhecidas.
- A migration `20261114000000_append_only_audit` rejeita `UPDATE` e `DELETE` em
  `ai_actions`. O teste PostgreSQL correspondente está escrito, mas ainda precisa
  ser executado no ambiente isolado/CI após a migration.
- Configuração operacional agora falha cedo para bind HTTP, portas, CORS e nível de
  log inválidos. O relay emite eventos estruturados sem identificadores, credenciais,
  chaves ou conteúdo; coleta, retenção e alertas continuam responsabilidade do
  ambiente. Veja `packages/api/OPERATIONS.md`.
- `SIGTERM`/`SIGINT` fecham API, relay, auditorias pendentes e Prisma nessa ordem,
  com proteção contra chamada duplicada e prazo fail-safe. O Compose concede margem
  maior que o timeout interno.
- `x-request-id` é limitado a 8–128 caracteres seguros; valor ausente ou inválido
  vira UUID, e header, corpo de erro e log compartilham a mesma correlação.
- CORS mantém uma única origem exata e não anuncia credenciais de navegador; o
  desktop autentica por header explícito, sem cookies.
- A capability do WebView concede somente escuta e cancelamento de eventos
  (`listen/unlisten`). APIs core de path, janela, imagem, menu, tray e emissão não
  são expostas; `pnpm check:tauri-security` também vigia a CSP na CI Windows.
- A CSP pública não permite `unsafe-inline`, `unsafe-eval` nem WebSocket; as exceções
  de estilo e HMR local ficam somente em `devCsp`. O Radix Dialog não utilizado foi
  removido junto com 23 pacotes transitivos.
- JSON do relay e claims da identidade do operador entram como `unknown` e são
  estreitados na fronteira; não há `any` explícito no TypeScript de produção.
- O SHA truncado de `actions/setup-node` em `database.yml` foi corrigido.
  `pnpm check:versions` também exige SHA Git completo nas 13 actions remotas.
- O workflow de banco agora envia `SIGTERM`, aguarda até 15 segundos e exige saída
  zero da API compilada, em vez de apenas matar o processo no trap.
- OpenAPI, health, shell desktop e CLI operacional anunciam o candidato `0.1.1`;
  `pnpm check:versions` também vigia essas superfícies. O build da API limpa `dist`,
  exclui testes/mocks e falha se um arquivo de teste reaparecer no artefato.
- O CLI operacional agora mantém código de saída não zero quando um build, teste,
  backup ou migration falha. Três testes cobrem sucesso, dry-run e falha; a CI de
  banco executa `pnpm test:ops`.
- O CLI E2E foi reduzido a diagnósticos HTTP somente leitura. Placeholders de captura
  e cenários de escrita sobre rotas bloqueadas foram removidos; dois testes adicionais
  exigem falha para comando desconhecido, parâmetro inválido e catálogo sem credencial.
- Rotas legadas de sessão/MCP continuam publicadas como indisponíveis, mas não mantêm
  mais handlers falsos, estado em memória ou respostas de sucesso inalcançáveis. Seus
  schemas declaram diretamente apenas os resultados realmente possíveis.
- O cache geral de idempotência era inalcançável e foi removido junto com DDL em
  runtime, arquivo JSON, memória e timer. Somente pedidos de sessão conservam a
  implementação transacional, vinculada ao operador; outras mutações com a chave
  continuam falhando explicitamente com 503.
- Hooks Tauri selecionam explicitamente o workspace desktop, e a opção NSIS do CLI
  usa a invocação direta/travada também adotada pela CI. O gate de segurança vigia
  esses comandos depois que uma invocação antiga falhou antes do empacotamento.
- `THIRD-PARTY-NOTICES.md` cobre as 15 dependências Node e 23 dependências Rust
  diretas identificadas nos manifests. O gate `pnpm check:notices` roda na CI e
  também impede que os containers AGPL legados sejam descritos como implantação atual.
  O arquivo é incluído no bundle; a cópia de release foi comparada com a fonte por
  SHA-256 e resultou idêntica.
- A API agora possui deploy portátil somente com `dist`, dependências de produção e
  cliente Prisma gerado dentro do pacote de banco. O import isolado passa; fontes,
  testes, TypeScript, Vitest e Prisma CLI não entram no artefato.
- O Dockerfile separa `build`, `migrate` e `runtime`. O runtime executa como `node`,
  não contém pnpm/toolchain/fontes e publica healthcheck em `/readyz`; migrations
  usam um alvo de manutenção separado. `pnpm check:api-deploy` protege esses
  invariantes e agora é gate da CI de banco.
- Docker CLI não está disponível neste Windows, portanto a imagem nova não foi
  construída localmente. O pacote implantável foi validado diretamente; renderização
  do Compose e build real do container permanecem para a CI/ambiente isolado. O
  workflow agora constrói e inspeciona `runtime` e `migrate`, mas essa mudança local
  ainda não possui execução remota porque os commits não foram enviados.
- Dependabot foi configurado semanalmente, com limite de três PRs por ecossistema,
  para pnpm, Cargo, GitHub Actions, Dockerfile e Compose. `check:versions` exige as
  cinco entradas e agora roda também no workflow Linux; a automação só começa após
  estes commits chegarem ao branch padrão.
- API e migration no Compose agora usam raiz somente leitura, `/tmp` efêmero de
  64 MiB, `cap_drop: ALL` e `no-new-privileges`. O gate exige os controles e a CI
  inspeciona as imagens sob as mesmas restrições; execução real remota ainda depende
  do envio dos commits.
- O workflow Linux foi ampliado para aplicar migrations pela imagem de manutenção,
  iniciar o runtime endurecido contra o PostgreSQL descartável, aguardar `/readyz`,
  encerrar por `SIGTERM` e exigir código zero. `HOME=/tmp` evita escrita na raiz; a
  prova continua pendente até os commits chegarem ao remoto.
- O workflow Linux agora limita `GITHUB_TOKEN` a `contents: read` e o job a 45
  minutos. `check:versions` exige em todos os workflows timeout por job, checkout
  com `persist-credentials: false`, permissão de conteúdo somente leitura e Actions
  fixadas por SHA completo.
- `.dockerignore` passou de blacklist para allowlist: apenas manifests raiz e os
  pacotes necessários entram no contexto. O gate exige exclusões de ambientes,
  credenciais, certificados, bancos, backups, dados, logs e artefatos gerados.
- CI remota verde conhecida refere-se ao commit-base anterior, não ao worktree atual.

## Evidência física local

Há prova local de captura física, JPEG/assembler, frame cifrado por TLS local,
movimento no-op e clique/digitação confinados a uma janela descartável. Isso não é
prova de sessão remota entre computadores. Veja `apps/desktop/NATIVE_IO_DESKTOP.md`
e `docs/DESEMPENHO-WINDOWS.md`.

## O que falta para produção

1. Executar o roteiro de `docs/PILOTO-WINDOWS.md` em dois computadores Windows
   autorizados, com pessoas nas duas pontas.
2. Implantar API HTTPS, PostgreSQL e relay TLS em ambiente isolado e repetir
   migrations, backup/restauração, preflight e testes condicionais.
3. Validar VIEW e CONTROL instalados: consentimento, recusa, expiração, revogação,
   perda de rede, reconexão e ausência de entrada posterior à parada.
4. Repetir a revisão de segurança sobre o candidato final e tratar qualquer novo
   achado; os três achados desta rodada foram corrigidos.
5. Assinar binário e instalador com Authenticode e definir o processo de release.
6. Fechar decisões de LGPD sobre controlador, finalidade, retenção e exclusão,
   inclusive para o arquivo local de provas confirmadas. O mapa técnico está em
   `docs/DADOS-E-RETENCAO.md` e não autoriza prazos nem exclusões.
7. Medir latência, fluidez, CPU e memória durante uma sessão remota real.

## Próxima ação recomendada

Prepare o ambiente isolado e uma segunda máquina. Execute primeiro o preflight
somente leitura; não tente contornar blockers:

```powershell
pnpm install --frozen-lockfile
pnpm check:versions
node --env-file="C:\caminho-seguro\remotedesk.env" scripts/ops/pilot-preflight.js
```

Registre commit, hashes, versões do Windows e topologia sem incluir credenciais ou
conteúdo de tela. O veredito atual continua **parcial**, não pronto para produção.
