# SPEC — Melhorias drásticas do RemoteDesk

Data: 20/11/2026. Branch: `feat/drastic-ui-performance-security-20261120`.
Base original: `f91228bd3d70b12b76f5c79111b815cbdd312d33` (`master`).
Na revalidação, HEAD da branch era `c2c6435` (`test(desktop): protege regra de
movimento reduzido`) e esta SPEC estava como arquivo novo, não comitado.

## Objetivo

Evoluir o RemoteDesk em frentes isoladas: interface do aplicativo, animações
desktop, site público/SEO, API, desempenho/cache, segurança e autossustentação.
Cada frente deve produzir incrementos testáveis e commits locais pequenos até
amanhã, sem parar por falta de frente pendente; ao esgotar uma frente, executar
verificação, revisar achados e documentar o próximo incremento. O Fiscal já tem
rotina horária ativa para fiscalizar e propor novas demandas dentro do escopo.

## Escopo

- Aplicativo desktop: `apps/desktop/src`, priorizando `SupportApp.tsx`,
  componentes, hooks, serviços e tokens visuais.
- Animações desktop: transições de navegação, estados de carregamento e
  feedback de ações em `components/`, `hooks/` e `styles/`, leves e acessíveis.
- Site público: `packages/api/src/routes/landing.ts` e rotas de download/docs
  relacionadas, mantendo o HTML publicado como fonte verificável.
- API: `packages/api/src/routes`, `plugins`, `services` e testes, priorizando
  contratos, validação, autorização, idempotência, erro e observabilidade sem
  segredos.
- Desempenho: carregamento, lazy loading, consultas repetidas, cache com
  invalidação explícita e limites de tamanho; nunca cachear segredos.
- Segurança: revisão de fail-closed, origens, consentimento, autorização,
  transporte, segredos e testes adversariais; ampliar testes antes de mudar
  comportamento.
- Autossustentação: gates locais existentes em `AGENTS.md`/`package.json`,
  documentação de continuidade e verificações reproduzíveis no checkout.

## Fora de escopo

- `.Reoli-AI`, outros projetos e alterações externas sem pedido explícito.
- Push, deploy, alteração de VPS, mensagens externas, pagamentos e exclusões.
- `git reset`, `checkout`, `clean`, `stash`, `rebase`, force push ou reescrita
  de histórico.
- Declarar produção/prontidão remota com base em mock, build verde ou dois
  processos locais.
- Habilitar acesso desassistido, restaurar consentimento após reinício ou
  enfraquecer a exigência de aprovação nativa.
- Testes físicos `ignored` sem host Windows autorizado e ocioso.

## Premissas

- A ordem é SPEC -> pesquisa aplicada -> implementação -> TDD/testes ->
  auditoria -> fiscalização E2E -> commit local. Deploy só com autorização
  humana expressa.
- Os Montadores recebem uma frente isolada cada um; não conversam entre si,
  não editam arquivos uns dos outros, não mudam esta SPEC e entregam só ao
  coordenador.
- Cada frente usa arquivos separados sempre que possível. Nenhum arquivo pode
  passar de 750 linhas sem justificativa escrita e aprovação do Maestro (Líder do Squad).
- A branch pedida pelo usuário já existe no checkout. Não criar outra branch
  nem trocar de branch.

## Riscos

- Concorrência entre agentes no mesmo checkout pode sobrescrever trabalho;
  exigir `git status` antes de cada edição e commits por frente.
- Melhorias visuais podem quebrar foco, movimento reduzido ou leitura em
  telas estreitas; exigir testes de acessibilidade e responsividade.
- Cache pode vazar ou prolongar acesso revogado; exigir escopo por origem,
  chave, expiração, invalidação e nenhum token secreto persistido.
- Mudanças de CORS/SEO/security headers podem ampliar superfície; exigir
  testes de rejeição e revisão antes de aprovar.
- Site com HTML grande e fontes remotas pode piorar desempenho e privacidade;
  medir tamanho, evitar bloqueio de renderização e manter fontes locais/system.

## Arquitetura e frentes isoladas

### F1 — Interface do aplicativo (Designer/Frontend + Montador isolado)

Arquivos: `apps/desktop/src/SupportApp.tsx`, `components/`, `hooks/`, `styles/`.
Ações: dividir o shell em componentes menores, extrair tipos/constantes,
simplificar a jornada por papel, preservar contexto do pedido entre telas,
melhorar estados vazios/erro/carregamento, responsividade e animações curtas
respeitando `prefers-reduced-motion`. Manter foco visível e a identidade nativa
fora do frontend persistente.

Critérios de aceite:
- Nenhum componente/hook gigante; arquivos <= 750 linhas, exceto aprovação escrita.
- Navegação e fluxo de pedido com testes para fluxo feliz, erro, recarga e
  troca de área.
- Layout útil em largura estreita, sem rolagem horizontal e com alvos tocáveis
  legíveis.
- Animações usam transform/opacity, duram pouco e desaparecem com movimento
  reduzido.
- Nenhuma aprovação visual substitui consentimento humano/nativo.

### F1b — Animações desktop (Designer/Frontend + Montador isolado)

Arquivos: `apps/desktop/src/components/`, `hooks/`, `styles/`, testes visuais.
Ações: criar transições curtas para troca de área, abertura de painéis, envio
de pedido e estados de erro; usar apenas `transform`/`opacity`, evitar layout
thrashing e manter uma única origem de tokens de duração/easing.
Critérios de aceite:
- Teste cobre classe/estado da animação e bloqueio por `prefers-reduced-motion`.
- Nenhuma animação bloqueia foco, leitura, clique ou consentimento.
- Duração curta e sem biblioteca pesada adicionada sem medição e justificativa.
- `pnpm --filter @remotedesk/desktop test`, lint e typecheck passam.

### F2 — Site público, copy e SEO

Arquivos: `packages/api/src/routes/landing.ts`, testes de landing/download.
Ações: reescrever copy com proposta de valor clara e sem promessa não
comprovada; refatorar HTML/CSS em constantes/funções pequenas dentro do limite
de linhas; melhorar responsividade, contraste, acessibilidade, metadados
canonical/OpenGraph/Twitter, título/descrição por página e links seguros.
Critérios de aceite:
- HTML válido e testado em `GET /site` com metadados esperados e sem segredos.
- Breakpoints testados por inspeção de CSS e teste automatizado quando viável.
- Sem `target="_blank"` sem `rel="noopener"`, e sem links para origens
  arbitrárias.
- Copy não afirma "*ponta a ponta*" ou prontidão de produção sem evidência
  vigente no checkout; usar linguagem precisa sobre cifrado transportado e
  consentimento nativo.
- Arquivo da rota <= 750 linhas; se a refatoração exigir mais, dividir em
  módulos de template/constantes.

### F3 — Desempenho e cache

Arquivos: `apps/desktop/src/services/`, `hooks/`, `packages/api/src/services/`.
Ações: medir antes de otimizar; eliminar repetições evidentes de API e
renderização; introduzir cache pequeno, com chave por origem/identidade, TTL,
invalidação em logout/revogação/troca de servidor e sem tokens em storage;
manter lazy loading e Suspense com estados acessíveis.
Critérios de aceite:
- Teste que falha antes da mudança e passa depois para cada comportamento de
  cache/invalidação.
- Nenhum segredo em `localStorage`, logs, query string, URL ou nome de chave de
  cache.
- Erro de rede não é tratado como aprovação, presença confirmada ou sucesso.
- `pnpm check:bundle`, typecheck e testes da área afetada passam.

### F3b — API (Desenvolvedor/Backend + Montador isolado)

Arquivos: `packages/api/src/routes`, `schemas`, `services`, `plugins` e
`packages/api/src/test`. Ações: endurecer contratos de entrada/saída, validação,
autorização, idempotência, respostas de erro e observabilidade sem segredos;
preservar compatibilidade das rotas usadas pelo desktop e pelo site.
Critérios de aceite:
- Payload inválido é rejeitado com 4xx; ausência de permissão é rejeitada sem
  vazar estado ou recurso.
- Operação idempotente repetida não duplica efeito e tem teste de regressão.
- Erro não expõe stack, token, senha, convite, URL com credencial ou dado DPAPI.
- Rota/serviço <= 750 linhas; se exceder, extrair módulo de schema/serviço.
- `pnpm --filter @remotedesk/api test`, typecheck e lint passam.

### F4 — Segurança e autossustentação

Arquivos: plugins/rotas/serviços da API, testes de segurança, `AGENTS.md`,
`docs/AI-CONTINUITY.md`, scripts de quality.
Ações: revisar fail-closed, origens explícitas, expiração, idempotência,
autorização por dispositivo/sessão, segredos em log, CSP/capabilities Tauri e
testes adversariais; documentar descobertas e gates reproduzíveis.
Critérios de aceite:
- Teste de rejeição para origem não autorizada e para ausência de permissão.
- Nenhuma chave privada, JWT, senha, convite, URL com credencial ou dado DPAPI
  em código/log/teste/doc.
- Migrações destrutivas e alteração de banco existente continuam proibidas
  sem revisão/autorização.
- `pnpm check:tauri-security`, `pnpm check:versions`, `pnpm check:lines`,
  `pnpm check:notices` e testes adversariais aplicáveis passam.

## Tarefas e entrega

1. Coordenador confirma branch, estado limpo e distribui F1-F4 em frentes
   isoladas.
2. Cada frente registra baseline (comando + saída + exit code) antes de mexer.
3. TDD: escrever teste que falha, implementar incremento, testar verde,
   refatorar, commit Conventional Commit pequeno.
4. Ao fim de cada incremento: rodar verificações proporcionais e entregar
   Status/Result/Evidence ao coordenador.
5. Auditoria de segurança e arquitetura; fiscalização E2E com veredito.
6. Atualizar `docs/AI-CONTINUITY.md` com o estado real, sem apagar histórico.

## Comandos de verificação

Adaptar ao root do checkout:

```bash
git status --short --branch
pnpm check:versions
pnpm check:lines
pnpm check:bundle
pnpm check:tauri-security
pnpm check:notices
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter @remotedesk/desktop test
pnpm --filter @remotedesk/api test
git diff --check
```

Comandos Rust e Postgres isolado conforme `AGENTS.md` quando a frente tocada
os exigir. Evidência válida = comando + resultado observado + exit code.

## Definição de pronto

- Cada frente com testes verdes e evidência local registrada.
- Diff revisado, sem segredos, sem arquivos acima de 750 linhas e sem
  alteração de branch alheia.
- Commits locais pequenos e Conventional Commits na branch
  `feat/drastic-ui-performance-security-20261120`.
- Relatório final separa claramente evidência local, CI, aplicativo instalado
  e teste físico; nada é chamado de deploy ou produção sem autorização.

## Fiscalização horária

Rotina existente e ativa do Fiscal: `b387e163-b664-49c7-9b6c-1cdddfa6eeff`,
`Fiscalização horária RemoteDesk`, agente `agent-d7dec46e`,
schedule `hourly` no minuto `0`, timezone `UTC`, `active: true`, `runIn: thread`.
A rotina já fiscaliza canal/checkout, branch, commits, SPEC, testes/evidência,
Conventional Commits, diff e atrasos em segurança/API/front/performance, e
entrega Status, 3 prioridades, riscos e evidência. Não criar duplicata.
Se mudar de agente, atualizar a rotina existente em vez de criar outra.
