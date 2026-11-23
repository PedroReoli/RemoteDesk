# Estado dos testes

Atualizado em 18/11/2026. O checkout e a CI do commit escolhido são a fonte de
verdade; este resumo não substitui a execução dos comandos.

## Inicialização Windows — rodada mais recente

- Commits `1677de5` e `e72ccc1`: launcher sem encerramento/exclusão automática,
  worker para armazenamento, gate de readiness nativo e tela de espera fail-closed.
- Aprovados: 95 frontend, 108 unitários Rust, 14 adversariais debug, oito Ops,
  typecheck/build, lint, rustfmt/Clippy e gates de versão/linhas/bundle/capability.
  Cinco testes físicos permaneceram ignorados. Houve ruído AbortError de teardown
  do fetch em Happy DOM, mas a suíte concluiu sem testes reprovados.
- Novo NSIS reconstruído e NotSigned; hash em `docs/AI-CONTINUITY.md`.
- Não houve abertura/instalação do aplicativo, Playwright ou sessão remota. Não
  afirmar que o defeito visual foi reproduzido/resolvido apenas pelos testes ou build.
  Os marcadores documentados em `docs/INICIALIZACAO-WINDOWS.md` permitem localizar
  a etapa na próxima execução autorizada.

## Jornada por código — rodada mais recente

- Fonte: `9453863`, `e3553d6`, `4966333`. Guia: `docs/SUPORTE-SIMPLIFICADO.md`.
- 91 testes frontend, 71 API (sem integrações ignoradas no PostgreSQL isolado),
  nove database, 14 shared e cinco Ops aprovados.
- Rust: 103 unitários aprovados, cinco físicos ignorados; 14 adversariais aprovados
  em release. O comando adversarial debug encontrou o executável em uso; o processo
  existente foi preservado. Não executar nem encerrar app era a restrição desta rodada.
- Migration nova passou em banco separado; `prisma migrate diff` não apontou drift.
  A primeira tentativa via túnel SSH sofreu timeouts; execução junto ao banco
  isolado passou, inclusive com paralelismo padrão. Não é evidência de CI do GitHub.
- Typecheck, builds, lint, Clippy, rustfmt, versions/lines, capability/CSP, notices,
  bundle sem Design System, pacote mínimo da API e diff passaram.
- NSIS reconstruído e confirmado `NotSigned`; hash vigente em `docs/AI-CONTINUITY.md`.
- Sem Playwright, teste visual, instalação ou sessão entre computadores. Nenhum
  teste físico `ignored` foi acionado. API/banco principais continuam sem atualização;
  código novo necessita publicação coordenada de API + migration + desktop.

O restante registra rodadas anteriores; a interface padrão não é mais o shell de
sete áreas. Esse shell permanece nas ferramentas avançadas de compatibilidade.

## Rodada de usabilidade de 17/11

- Mudanças de produto em `b20b1b2` e `caef4e1`: galeria web independente em Ops [8],
  orientação inicial por papel, API publicada por padrão, foco na navegação e
  diagnóstico avançado recolhido.
- Aprovados nesta rodada: 87 testes frontend, typecheck, build frontend, lint,
  bundle sem galeria, capability/CSP, versões, limite de linhas, cinco testes
  operacionais e `git diff --check`.
- Rust: 100 unitários e 14 adversariais aprovados; cinco testes físicos permaneceram
  ignorados. O primeiro comando adversarial encontrou o executável debug aberto
  pela revisão; após encerrar esse processo de desenvolvimento, a repetição passou.
- NSIS foi reconstruído após as mudanças e continua `NotSigned`. Hash em
  `docs/AI-CONTINUITY.md`. Novo instalador não foi instalado nesta rodada.
- Galeria e sete áreas do produto inspecionadas no navegador local; campos da
  galeria e seção de diagnóstico avançado verificados. Tauri debug compilou/iniciou.
- Login real, contas/concessões, sessão instalada entre dois computadores,
  desempenho remoto e CI do novo commit continuam não verificados nesta rodada.
- CORS da VPS é do instalador e rejeita a origem Vite; seguir a escolha de ambiente
  em `docs/ROTEIRO-TESTES-APLICACAO.md`. Build saudável não resolve essa diferença.

As seções seguintes preservam também resultados da rodada de 14/11; não significam
que todas as suítes de API, banco, auditorias e CI foram repetidas em 17/11.

## Evidência automatizada atual

- Desktop React: 87 testes aprovados e typecheck aprovado. Doze testes de protótipos
  sem consumidor foram removidos com o código morto; não contam como perda de
  cobertura do aplicativo acessível.
- Após a consolidação das primitivas e estados operacionais, os 87 testes do desktop,
  o build Vite e o gate que exclui a galeria de desenvolvimento continuaram verdes.
  Os testes focados também cobrem pedidos pendentes, aprovados, revogados e expirados
  após a tradução dos estados visíveis.
- Os testes de identidade e relay exigem agora os rótulos em português e rejeitam os
  estados internos `REGISTERED`, `REVOKE_PENDING` e `Estado: ready` no conteúdo
  apresentado. Os 87 testes, typecheck, lint, build e `check:bundle` passaram depois
  dessa mudança.
- O teste de consentimento do host também exige o rótulo localizado e rejeita
  `PENDING` no conteúdo visível. A suíte permaneceu em 87 testes verdes após a
  organização responsiva dos detalhes e da validade do pedido.
- API: 61 testes aprovados; oito integrações PostgreSQL são ignoradas quando
  `REMOTEDESK_TEST_DATABASE_URL` não aponta para o banco isolado autorizado.
- Database: nove testes de backup/restauração; shared: 14 testes de contratos.
- Rust: 100 testes unitários e 14 adversariais aprovados. Cinco testes físicos são
  `ignored` por padrão e não devem ser executados em um computador em uso.
- Rustfmt e Clippy (`--all-targets`, warnings como erro) passam localmente e são
  gates do workflow Windows.
- A CI `database.yml` aplica migrations em PostgreSQL descartável e cobre seed,
  integrações, backup/restauração, drift do schema e encerramento gracioso da API
  compilada por `SIGTERM`.
- A mesma CI constrói os alvos Docker `runtime` e `migrate`, exige usuário `node`,
  rejeita fontes e pnpm no runtime e confirma schema/toolchain no alvo de manutenção.
  As inspeções rodam com raiz somente leitura, `/tmp` efêmero, capabilities removidas
  e `no-new-privileges`, iguais às restrições declaradas no Compose.
- O workflow também usa a imagem `migrate` no PostgreSQL descartável, sobe a imagem
  `runtime`, exige `/readyz`, envia `SIGTERM` e requer saída zero antes de continuar
  os testes de banco. Essa execução ainda aguarda o envio dos commits à CI remota.
- A CI `windows.yml` cobre frontend, testes Rust unitários/adversariais, build NSIS,
  hashes e o estado Authenticode esperado.
- O NSIS do checkout atual foi construído localmente com dois jobs, e executável e
  instalador passaram na verificação `NotSigned`. O hash do instalador está em
  `docs/AI-CONTINUITY.md`; instalação e abertura não foram repetidas nesta rodada.
- A CI `security.yml` audita dependências de produção Node e o `Cargo.lock` com
  RustSec.
- `pnpm check:versions` valida, além dos manifests/NSIS, que as 13 actions dos
  workflows estão fixadas em SHA Git completo, que API, desktop e CLI anunciam a
  mesma versão e que cinco ecossistemas permanecem cobertos pelo Dependabot. Também
  exige `contents: read`, timeout em todos os jobs e checkout sem credenciais
  persistidas nos três workflows.
- `pnpm lint` executa ESLint real com zero warnings; também é gate de
  `database.yml`. Vitest, Happy DOM e a dependência transitiva `minimatch` foram
  atualizados; `pnpm audit` termina sem vulnerabilidades conhecidas.
- `pnpm build:api` limpa saídas antigas, não publica testes/mocks e falha se esses
  arquivos reaparecerem em `dist`.
- `pnpm check:bundle` comprova que a galeria `Design System`, exclusiva de
  desenvolvimento, não aparece no bundle público e roda na CI Windows.
- `pnpm test:ops` executa cinco testes: comprova que o CLI operacional não executa
  comandos no dry-run, não transforma falhas em saída verde e que o diagnóstico E2E
  rejeita comandos removidos, parâmetros inválidos e catálogo sem autenticação.
- `pnpm check:notices` compara os manifests com os avisos de terceiros e exige
  cobertura de todas as dependências diretas Node/Rust, além de exigir que o arquivo
  seja recurso do bundle Tauri.
- `pnpm check:tauri-security` exige capability mínima do WebView e as diretivas CSP
  fail-closed, separando exceções de desenvolvimento; roda na CI Windows.
- `pnpm check:api-deploy` gera o cliente Prisma próprio do pacote, compila a API,
  cria um deploy somente de produção e o importa isoladamente. O gate também rejeita
  fontes, testes, TypeScript, Vitest ou Prisma CLI no alvo de runtime e confere os
  estágios `runtime`/`migrate` selecionados pelo Compose e construídos pela CI.
  O mesmo gate exige allowlist do contexto Docker e exclusões explícitas para
  ambientes, chaves, certificados, backups e dados locais.

## Gates locais sem interface gráfica

```powershell
pnpm check:versions
pnpm check:lines
pnpm lint
pnpm typecheck
pnpm test
pnpm build:desktop
pnpm check:bundle
pnpm check:tauri-security
pnpm check:notices
pnpm check:api-deploy
pnpm build:api
pnpm test:ops
cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib -- --test-threads=1
cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --test adversarial_verification -- --test-threads=1
cargo +1.99.1 fmt --manifest-path apps/desktop/src-tauri/Cargo.toml -- --check
cargo +1.99.1 clippy --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
pnpm audit --audit-level high
git diff --check
```

## O que estes testes não provam

Build verde, mocks, dois processos locais e captura física isolada não provam uma
sessão remota real. Produção ainda exige o roteiro de `docs/PILOTO-WINDOWS.md` em
dois computadores autorizados, PostgreSQL/API/relay isolados, candidato assinado,
medidas de desempenho e as decisões de retenção/LGPD descritas em
`docs/DADOS-E-RETENCAO.md`.

Consulte `docs/AI-CONTINUITY.md` para o ponto de retomada e
`docs/SECURITY-REVIEW-2026-11-14.md` para os riscos já tratados.
