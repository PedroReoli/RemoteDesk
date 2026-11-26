# MAD-DOC-SEC — Plano de Sprints de Segurança

- **Projeto:** RemoteDesk
- **Repositório:** `PedroReoli/RemoteDesk`
- **Base:** `master @ 27ae59517fb662352eb60adbb3d0c39c48ebc54e`
- **Data do plano:** 2026-11-24
- **Responsável:** Segurança
- **Natureza:** documento de planejamento. Nenhuma correção de código, teste, deploy, rotação de chave, permissão ou push é executada por este arquivo.

## 1. Objetivo do plano

Transformar as lacunas de segurança já identificadas em sprints pequenas, ordenadas e auditáveis. Cada sprint separa:

1. **Correção de código:** mudança mínima no código versionado.
2. **Teste:** prova automatizada da correção.
3. **Verificação operacional:** checagem de configuração/ambiente, sem deploy.

Nenhuma sprint deste plano autoriza deploy, migração, rotação de segredos, alteração de permissões ou push. Essas ações precisam de autorização humana específica.

## 2. Evidências usadas como âncora

Leitura direta no SHA `27ae59517fb662352eb60adbb3d0c39c48ebc54e` via GitHub MCP em 2026-11-24:

- `packages/api/src/plugins/auth.ts`: `x-test-role` aceito quando `VITEST` ou `NODE_ENV=test`; API key vira `OPERATOR`; papel JWT é revalidado no banco.
- `packages/api/src/server.ts`: CORS por `corsOrigin(process.env.CORS_ORIGIN)`, Helmet com nonces, CSP/HSTS condicionados a `NODE_ENV=production`, JWT HS256 sem cache e bind padrão de relay em `127.0.0.1`.
- `packages/api/src/services/runtime-config.ts`: validação fail-closed de `CORS_ORIGIN`, `API_HOST`, `LOG_LEVEL` e portas.
- `packages/api/src/routes/landing.ts` e `packages/api/src/routes/landing/assets.ts`: script externo `/assets/landing.js` com nonce do Helmet.
- `packages/api/src/test/openapi.test.ts`, `download-and-landing.test.ts`, `sprint2.test.ts`, `security-fail-closed.test.ts`, `signaling-relay.test.ts`: cobertura existente de CORS, JWT, landing/nonce, RBAC, fail-closed e relay.
- `apps/desktop/src-tauri/tauri.conf.json` e `.github/workflows/windows.yml`: CSP Tauri com gate `check:tauri-security`.
- `infra/docker/docker-compose.vps-traefik.yml` e `packages/api/SIGNALING_RELAY.md`: `NODE_ENV=production`, API/relay em `0.0.0.0` dentro do container e publicação controlada por `SIGNALING_BIND_ADDRESS`.

Resultado anterior de MAD-03 no checkout A: suíte da API com 68 testes `passed`, 9 `skipped`, `exit 0`. Isso é evidência do passado, não substitui a baseline atual do `master`.

## 3. Regras comuns de todas as sprints

- Trabalhar em worktree/branch local isolado; **não tocar `master`**.
-Não reabrir nem mesclar PRs antigos; qualquer mudança deve nascer contra `27ae595`.
- Antes de cada sprint, registrar: SHA real, UTC, comando, exit code, `passed/failed/skipped` e link/arquivo de log.
- Não registrar conclusão de pronto sem evidência atual.
- Não ler `.env`, valores de `JWT_SECRET`, chaves, senhas, tokens ou certificados privados. Somente nomes de variáveis, presença/ausência e formato.
- Não rodar deploy, migration, rotação de chave, alteração de permissão, push, merge ou exclusão remota.
- Sempre que a sprint tocar autenticação, telefone/sessionamento remoto, relay ou landing, rodar a suíte da API e os testes diretos afetados.

## 4. Ordem recomendada

1. `SEC-01` — helper `x-test-role` e gate de ambiente de teste.
2. `SEC-02` — CSP/HSTS/nonce em produção.
3. `SEC-03` — CORS/Tauri.
4. `SEC-04` — JWT, papéis e API key.
5. `SEC-05` — relay TLS e autorização.
6. `SEC-06` — bind/firewall do relay.
7. `SEC-07` — advisories RustSec de `cookie`/`url`.
8. `SEC-08` — segredos por nome e logs seguros.
9. `SEC-09` — baseline final de evidências de segurança no `master`.

`SEC-01` a `SEC-05` podem ser preparadas em paralelo em worktrees distintos, mas a integração depende de `QA-01`/baseline de CI e da revisão de Segurança. `SEC-06` depende de autorização operacional; `SEC-07` depende de diagnóstico de advisories; `SEC-09` depende de todas as anteriores.

---

## SEC-01 — `x-test-role` fora de teste

- **Objetivo:** impedir que um cabeçalho de teste autorize papel arbitrário fora de VITEST/`NODE_ENV=test`.
- **Arquivos/ambiente alvo:**
  - Correção de código: `packages/api/src/plugins/auth.ts`.
  - Teste: `packages/api/src/test/security-test-role.test.ts` (novo) e testes que usam `x-test-role`.
  - Ambiente: API local, `NODE_ENV` controlado pelo harness de teste; nunca produção real.
- **Fora de escopo:** deploy, produção real, segredos, permissões, mudança de contrato público, remoção dos helpers de teste usados pela suíte.
- **Dependências:** worktree isolado; baseline de teste atual; QA deve confirmar como `VITEST` é definido pelo runner.
- **Correção de código:** concentrar a autorização de teste em uma função única e explícita, por exemplo `isTestRoleHeaderEnabled()`, com condição rigorosa e impossível de ativar por configuração de produção. Manter as rotas públicas atuais.
- **Teste:**
  - com sinal de teste ativo, `x-test-role: OPERATOR` continua funcionando nos testes existentes;
  - com `NODE_ENV=production` e sem `VITEST`, `x-test-role: ADMIN` retorna `401` em rota protegida;
  - com `NODE_ENV=development` e sem `VITEST`, `x-test-role: ADMIN` retorna `401`;
  - suíte completa da API sem regressão.
- **Critério de aceite:** nenhum caminho de código usa `x-test-role` fora de teste; todos os testes antigos que dependem dele continuam verdes; diff revisado por Segurança.
- **Testes/evidências:** `pnpm --filter @remotedesk/api test`, `pnpm --filter @remotedesk/api typecheck`, `pnpm --filter @remotedesk/api lint`, com UTC, SHA, exit code e contadores.
- **Riscos:** quebrar testes legados se o sinal de teste for mal detectado; falso sentimento de segurança se produção estiver rodando com `NODE_ENV=test`.
- **Rollback:** reverts only do commit local da sprint; nenhuma exclusão de branch remota; se o helper novo falhar, restaurar `auth.ts` no worktree e documentar o motivo.

## SEC-02 — CSP/HSTS/nonce em produção

- **Objetivo:** provar que headers de produção existem e que o nonce da landing é aplicado de ponta a ponta.
- **Arquivos/ambiente alvo:**
  - Correção de código: somente se o teste revelar defeito; candidatos `packages/api/src/server.ts`, `packages/api/src/routes/landing.ts`, `packages/api/src/routes/landing/assets.ts`.
  - Teste: `packages/api/src/test/openapi.test.ts`, `packages/api/src/test/download-and-landing.test.ts`, `packages/api/src/test/sprint2.test.ts`.
  - Verificação operacional: configuração de Compose/Traefik, sem deploy.
- **Fora de escopo:** flexibilizar CSP, habilitar `unsafe-inline`, desligar HSTS, ler certificados privados, mexer em DNS/Traefik.
- **Dependências:** `SEC-01` para estabilidade do harness de `NODE_ENV`; JWT de teste apenas em memória, nunca segredo real.
- **Correção de código:** se necessário, mover a política CSP/HSTS para configuração isolada e reutilizável, mantendo Helmet `enableCSPNonces`.
- **Teste:**
  - construir servidor com `NODE_ENV=production` e segredo sintético válido apenas no processo de teste;
  - `GET /healthz`: afirmar `content-security-policy` e `strict-transport-security` com `max-age=31536000`;
  - `GET /site`: afirmar `<script src="/assets/landing.js" nonce="...">`, sem `<script>` inline e com nonce consistente com o header;
  - `GET /assets/landing.js`: tipo JavaScript, `nosniff` e conteúdo sem segredos;
  - verificar que `devCsp` Tauri permanece apenas de desenvolvimento e que o gate `check:tauri-security` continua.
- **Critério de aceite:** headers e nonce provados por teste automatizado no SHA da sprint; CSP de produção sem `unsafe-inline`; HSTS presente; nenhuma evidência de nonce vazio.
- **Testes/evidências:** comandos da sprint `SEC-01` mais `pnpm check:tauri-security`; salvar headers relevantes com valores não secretos.
- **Riscos:** nonce gerado por request pode impedir cache agressivo da landing; CSP rigorosa pode quebrar script de download se houver código inline não mapeado.
- **Rollback:** restore local dos arquivos alterados; se o teste revelar quebra real, bloquear a sprint e abrir achado, nunca relaxar CSP como “correção” automática.

## SEC-03 — CORS/Tauri

- **Objetivo:** manter allowlist rígida de origem e impedir regressão para wildcard ou credenciais de navegador.
- **Arquivos/ambiente alvo:**
  - Correção de código: `packages/api/src/services/runtime-config.ts`, `packages/api/src/server.ts`.
  - Teste: `packages/api/src/test/openapi.test.ts`.
  - Verificação operacional: `packages/api/OPERATIONS.md`, Compose e variáveis por nome.
- **Fora de escopo:** adicionar origens públicas, habilitar `credentials`, liberar `*` ou múltiplas origens, alterar rotas.
- **Dependências:** `SEC-02`; confirmação da origem real usada pelo WebView Tauri.
- **Correção de código:** manter `corsOrigin()` fail-closed; se houver necessidade de nova origem local, apenas uma das aprovadas, nunca padrão permissivo.
- **Teste:**
  - origens HTTPS exatas e locais aprovadas passam;
  - `*`, HTTP público, URL com caminho/query/fragmento, usuário/senha na URL e origens com porte errado falham;
  - preflight de `http://tauri.localhost` responde com origem exata e sem `access-control-allow-credentials`;
  - origem não configurada não recebe header CORS.
- **Critério de aceite:** allowlist documentada, testada e igual à configuração de produção por nome de variável; nenhuma credencial de navegador habilitada.
- **Testes/evidências:** teste CORS existente ampliado; evidência de configuração por nome (`CORS_ORIGIN=<valor não secreto>`), sem ler segredos.
- **Riscos:** origem Tauri diferente da esperada pode bloquear o app; análise incompleta pode incentivar whitelist ampla.
- **Rollback:** restore local; se uma origem legítima faltar, documentar exceção e voltar ao plano em vez de usar wildcard.

## SEC-04 — JWT, papéis e API key

- **Objetivo:** garantir que autenticação, revalidação de usuário e autorização ADMIN/OPERATOR/CLIENT_VIEWER não tenham bypass.
- **Arquivos/ambiente alvo:**
  - Correção de código: `packages/api/src/plugins/auth.ts`, `packages/api/src/routes/devices.ts`, `packages/api/src/routes/device-grants.ts`, `packages/api/src/routes/agent-pairing.ts`, `packages/api/src/routes/support.ts`.
  - Teste: `packages/api/src/test/sprint2.test.ts`, `security-fail-closed.test.ts`, novos testes de API key.
  - Ambiente: API local com banco mockado; produção apenas verificação de configuração por nome.
- **Fora de escopo:** criar usuários, alterar papéis reais, emitir tokens de produção, ler `JWT_SECRET`, mexer em permissões de sistema.
- **Dependências:** `SEC-01`; baseline de banco/QA para testes que dependem de usuário real.
- **Correção de código:** manter verificação HS256 sem cache, revalidação do usuário no banco e checagem explícita de `sub` para ações ADMIN. API key continua apenas `OPERATOR`, nunca ADMIN.
- **Teste:**
  - sem token e sem API key: `401`;
  - usuário inativo/deletado: `401`/`403` conforme rota;
  - token HS384 ou algoritmo diferente: rejeição;
  - API key válida em rota OPERATOR: permitida; em rota ADMIN: `403`;
  - API key inválida: `401`;
  - papel menor em rota maior: `403`;
  - acesso remoto session/MCP permanece fail-closed (`503`).
- **Critério de aceite:** nenhum teste mostra elevação de papel; API key não vira ADMIN; segredo de produção não aparece em log, diff ou evidência.
- **Testes/evidências:** suíte da API e testes diretos; salvar apenas status codes, mensagens públicas de erro e contadores.
- **Riscos:** mocks podem esconder regras reais de `isActive`/`deletedAt`; testes de API key podem usar segredos fictícios e devem ser claramente rotulados.
- **Rollback:** revert local; se mudança tocar middleware global, rodar suíte completa antes de qualquer integração.

## SEC-05 — Relay TLS e autorização

- **Objetivo:** preservar relay TLS-only, autorização por binding e proteção contra replay/revogação.
- **Arquivos/ambiente alvo:**
  - Correção de código: `packages/api/src/services/signaling-relay.ts`, `packages/api/src/server.ts`.
  - Teste: `packages/api/src/test/signaling-relay.test.ts`.
  - Ambiente: certificados de teste gerados localmente, nunca certificados privados de produção.
- **Fora de escopo:** expor relay na internet, desligar TLS, aceitar TLS 1.0/1.1, mudar protocolo de quadros, deploy.
- **Dependências:** `SEC-04`; runtime com suporte a TLS; evidência de CI ou execução local do teste de relay.
- **Correção de código:** manter TLS mínimo 1.2, limites, timeouts, verificação de binding/identidade, revogação e fechamento de sala.
- **Teste:**
  - conexão sem TLS falha;
  - certificado inválido/hostname errado falha;
  - agente/operador sem autorização falha;
  - identidade revogada falha;
  - payloads grandes ou lentos respeitam limites;
  - desligamento fecha salas e soquetes.
- **Critério de aceite:** testes de relay passam no SHA da sprint; nenhum caminho aceita sinalização sem TLS; logs não contêm segredos de handshake.
- **Testes/evidências:** `vitest run src/test/signaling-relay.test.ts` com UTC, exit code e contadores; evidência do `--help`/configuração de TLS sem valores privados.
- **Riscos:** teste dependente de `openssl`/runtime pode ser instável em Windows; mudanças no relay podem afetar desktop.
- **Rollback:** revert local; se houver regressão de handshake, manter `master` como fonte e abrir achado com logs sanitizados.

## SEC-06 — Bind/firewall do relay

- **Objetivo:** verificar que a superfície de rede do relay não fica aberta além da interface protegida.
- **Arquivos/ambiente alvo:**
  - Verificação operacional: `infra/docker/docker-compose.vps-traefik.yml`, `infra/docker/docker-compose.vps.yml`, `.env.example`, `packages/api/SIGNALING_RELAY.md`.
  - Ambiente: manifestos e configuração do host; **sem deploy e sem leitura de segredos**.
- **Fora de escopo:** alterar firewall real, abrir portas, mudar DNS, publicar serviço, ler valores de `.env`, deploy.
- **Dependências:** `SEC-05`; autorização explícita de DevOps/dono para qualquer verificação em host; plano de mudança se o resultado estiver errado.
- **Correção de código:** nesta sprint, normalmente nenhuma. Se o manifesto estiver errado, preparar diff local para revisão, sem aplicar em produção.
- **Teste/verificação:**
  - `SIGNALING_BIND_ADDRESS` é IPv4 explícito, não `0.0.0.0` na publicação;
  - `SIGNALING_LISTEN_HOST` dentro do container é coerente com o modelo documentado;
  - firewall do host permite somente a origem esperada;
  - porta do relay não aparece aberta em interface pública;
  - TLS termina no relay e os clientes verificam certificado/hostname.
- **Critério de aceite:** matriz de portas, interface, origem permitida e responsável, com evidência de comando/status; nenhuma alteração externa.
- **Testes/evidências:** saída sanitizada de inspeção de Compose/configuração, horário UTC e responsável; se não houver acesso ao host, status `BLOQUEADO`, não `OK`.
- **Riscos:** configuração declarada pode divergir do host real; firewall pode ser gerenciado fora do repositório.
- **Rollback:** nenhuma mudança operacional nesta sprint; se um diff local for preparado, rollback é não aplicar/reverter no worktree.

## SEC-07 — Dependências RustSec `cookie`/`url`

- **Objetivo:** classificar e reduzir advisories de dependências Rust sem introduzir mudanças major cegas.
- **Arquivos/ambiente alvo:**
  - Correção de código: `apps/desktop/src-tauri/Cargo.toml`, `apps/desktop/src-tauri/Cargo.lock` e código Rust que usa as crates afetadas.
  - Teste: `cargo fmt --check`, `cargo clippy`, `cargo test`, `pnpm check:tauri-security`, build desktop.
  - Verificação operacional: relatório de auditoria com versão da ferramenta e UTC.
- **Fora de escopo:** aceitar advisories sem prova, aplicar major upgrades sem análise de API, deploy, alteração de lockfile sem revisão, segredos.
- **Dependências:** `SEC-05`; CI/Rust disponível; diagnóstico prévio separado dos advisories baseline.
- **Correção de código:** priorizar patch/minor compatível; se a correção exigir major, abrir sprint separada com análise de API e testes de criptografia/URL.
- **Teste:**
  - auditoria atual no SHA da sprint com exit code e lista sanitizada;
  - `cargo test` para módulos que usam `cookie`/`url`;
  - build desktop e gate Tauri;
  - comparar antes/depois sem esconder advisories restantes.
- **Critério de aceite:** causa raiz classificada; correção mínima aplicada ou advisories restantes aceitos somente com parecer escrito de Segurança; nenhuma falha nova de build/teste.
- **Testes/evidências:** comandos, versões das ferramentas, UTC, exit code, saída de auditoria e hashes do lockfile antes/depois.
- **Riscos:** advisories podem ser transitivos e exigir atualização de árvore maior; patch pode quebrar compilação; cache de CI pode produzir resultado enganoso.
- **Rollback:** revert local de `Cargo.toml`/`Cargo.lock`; restaurar build anterior no worktree; nunca forçar push.

## SEC-08 — Segredos por nome e logs seguros

- **Objetivo:** documentar variáveis e fluxos de log sem expor valores nem criar vazamento em mensagens de erro.
- **Arquivos/ambiente alvo:**
  - Documentação/código: `.env.example`, `packages/api/OPERATIONS.md`, `packages/api/SIGNALING_RELAY.md`, `packages/api/src/server.ts`, `packages/api/src/services/runtime-config.ts`.
  - Teste: novo teste sanitizado de log/erro, se necessário.
  - Ambiente: somente nomes de variáveis e mensagens públicas.
- **Fora de escopo:** ler `.env`, abrir cofres, imprimir valores, rotacionar chaves, alterar permissões, exportar segredos, deploy.
- **Dependências:** `SEC-01` a `SEC-05`, porque mudanças de auth/relay podem alterar mensagens de erro.
- **Correção de código:** centralizar mensagens de configuração inválida sem incluir valores; garantir que logs não registrem API key, token, nonce secreto, certificado privado ou URL com credenciais.
- **Teste:**
  - configuração inválida gera erro com nome da variável, nunca valor;
  - requisições com API key inválida não devolvem a chave no corpo/header/log;
  - erro de JWT não inclui token;
  - busca automatizada por padrões óbvios de segredo em logs de teste resulta vazia.
- **Critério de aceite:** inventário de variáveis por nome; nenhum valor real em documento, diff, log ou evidência; mensagens de erro úteis e seguras.
- **Testes/evidências:** diff de documentação, teste de sanitização, saída de comando de busca com contagem zero; nunca anexar logs brutos suspeitos.
- **Riscos:** logs históricos podem conter segredos antigos; remover valores de logs atuais não apaga passado.
- **Rollback:** revert local; se um log suspeito aparecer, parar, notificar o dono e não replicar o valor no canal.

## SEC-09 — Baseline final de segurança no SHA atual

- **Objetivo:** consolidar evidência atual, após `SEC-01`–`SEC-08`, sem declarar pronto sem prova.
- **Arquivos/ambiente alvo:**
  - Repositório: `master @ 27ae595` e eventuais commits locais das sprints aprovadas.
  - Documentos: este `SECURITY.md`, `QA.md`, `DEVOPS.md`, `GOVERNANCE.md`.
- **Fora de escopo:** deploy, merge, push, fechar pendências por suposição, reabrir PRs antigos.
- **Dependências:** todas as sprints anteriores; baseline de CI/QA atual.
- **Correção de código:** nenhuma; somente ajuste deste plano se uma sprint revelar escopo novo.
- **Teste/verificação:**
  - suíte completa da API;
  - testes diretos de auth, CORS, landing/nonce, relay e sanitização de logs;
  - lint/typecheck;
  - gate Tauri;
  - auditoria RustSec;
  - revisão final de diff;
  - verificação de que nenhum segredo foi exposto.
- **Critério de aceite:** matriz com sprint, SHA, UTC, comando, exit code, contadores, responsável e link de evidência; qualquer item sem prova fica `BLOQUEADO`.
- **Testes/evidências:** relatório final de Segurança com Status, Resultado, Evidência, Riscos e Próximo passo.
- **Riscos:** CI incompleta no `master`; runtime ausente em algumas máquinas; dependências operacionais fora de alcance.
- **Rollback:** não aplicável a esta sprint documental; se uma evidência anterior for invalida, reabrir a sprint correspondente.

## 5. Matriz-resumo

| Sprint | Tipo principal | Bloqueio importante |
|---|---|---|
| SEC-01 | Código + teste | helper de teste mal detectado |
| SEC-02 | Teste + verificação operacional | CSP rigorosa quebrar landing |
| SEC-03 | Verificação de configuração + teste | origem Tauri divergente |
| SEC-04 | Código + teste | bypass de papel em API key/JWT |
| SEC-05 | Código + teste | handshake/regressão de relay |
| SEC-06 | Verificação operacional | sem acesso ao host/firewall |
| SEC-07 | Dependências + teste | advisories transitivos/major |
| SEC-08 | Código + documento | vazamento em logs históricos |
| SEC-09 | Consolidação | falta de CI/evidência atual |

## 6. Definição de pronto

Uma sprint só pode ser marcada como pronta quando:

- o diff foi revisado por Segurança;
- código, teste e verificação operacional estão separados;
- comando, UTC, SHA, exit code e contadores foram registrados;
- segredos apareceram apenas por nome;
- rollback foi descrito e é executável sem ação externa não autorizada;
- riscos restantes foram escritos, não omitidos.

Sem esses itens, o status é `BLOQUEADO` ou `RESSALVAS`, nunca `CONCLUÍDO`.
