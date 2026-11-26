# RemoteDesk — Matriz QA da revolução visual

Task: `MAD-UX-REVOL-2026`  
Projeto: RemoteDesk  
Repositório: `PedroReoli/RemoteDesk`  
Base autorizada: `master @ 27ae59517fb662352eb60adbb3d0c39c48ebc54e`  
Data: 2026-11-24  
Status do documento: plano proposto; nenhum teste foi executado nesta tarefa.

## 1. Escopo e responsabilidade

Validar, quando a implementação existir, a reforma visual do app Rust: layout moderno, animações curtas de surgimento, paleta pesquisada e justificada (não genérica), tutorial clicável passo a passo, CSS próprio para scroll/select/checkbox e demais controles, ausência de modais, sidebars esquerda e direita priorizadas, toasts em todos os fluxos e logs rastreáveis.

Este documento define critérios e evidências. Não autoriza executar testes, escrever código, alterar o repositório, fazer push, merge, deploy, mudar permissões ou ler segredos.

Referências de plano: `UX-REVOLUTION.md` (plano do Designer para esta frente, 19.042 bytes/192 linhas, SHA-256 `989c99be83c49d0e9c2994e14205cb73971cf6c27a47e10cb58cc33214543330`), `UX-FRONTEND.md` e `QA.md` neste mesmo diretório. Se houver conflito de critério com `UX-REVOLUTION.md`, o Designer esclarece antes da execução; não se resolve conflito alterando silentemente a matriz.

## 2. Regras de execução

1. Executar somente em checkout/worktree isolado, com HEAD e diff registrados. Não tocar `master`.
2. Antes de cada bloco: registrar `date -u +%FT%TZ`, `git rev-parse HEAD`, `git status --short`, versões de runtime e identificador do runner/SO.
3. Cada comando registrado deve conter diretório, UTC inicial/final, `exit code`, saída relevante e `passed/failed/skipped` quando o runner informar.
4. `PASS` exige exit 0, zero `failed`, nenhum `error` relevante, `skipped` justificado e artefatos preservados. `skipped` nunca conta como aprovação.
5. Qualquer `failed` em gate crítico bloqueia a sprint e as dependentes. Não usar retry cego, mudança de porta, `--no-verify`, suppressão de warning ou edição de resultado para obter verde.
6. Runtime ausente, harness ausente ou autorização ausente produzem `BLOQUEADO`, nunca `PASS`.
7. Logs não devem conter senhas, tokens, cookies, JWTs, `.env` ou dados pessoais. Para entradas adversariais, usar apenas valores descartáveis de teste.
8. Capturas devem ser nomeadas por sprint, cenário, viewport, estado e SHA; registrar hash SHA-256 e origem do build quando aplicável.
9. Nenhum resultado desta matriz prova prontidão de produção sem CI completa no SHA final e revisão humana dos diffs visuais.

## 3. Pré-requisitos verificáveis

| Pré-requisito | Como verificar antes de executar | Se ausente |
|---|---|---|
| Diff da reforma visual | `git status --short`, `git diff --stat`, lista de arquivos alterados e SHA | `BLOQUEADO`; não testar intenção como se fosse implementação |
| Ambiente isolado | `git rev-parse HEAD`, branch/worktree, `git status --short` | `BLOQUEADO`; não executar em checkout compartilhado sujo |
| Scripts de teste reais | ler `package.json` e arquivos de configuração presentes no diff | Só registrar comandos existentes; marcar demais como proposta |
| Runner visual | presença de harness de screenshot/DOM com versão e comando documentados | `BLOQUEADO` para gates visuais automatizados |
| Ambiente de toasts e logs | ponto de inicialização e fluxos instrumentados no diff | `BLOQUEADO` para os cenários correspondentes |

Comandos confirmados no `package.json` do checkout local inspecionado em 2026-11-24 (`3e0c6a96`): `pnpm lint`, `pnpm typecheck`, `pnpm test:ops`, `pnpm check:lines`, `pnpm check:bundle`, `pnpm check:tauri-security`, `pnpm check:notices`, `pnpm check:api-deploy`, `pnpm check:versions`, `pnpm build:api` e `pnpm build:desktop`. A base formal desta frente é `27ae595`; esses comandos precisam ser reconfirmados no checkout exato da execução antes de gerar evidência.

## 4. Matriz de testes

Os comandos marcados como “proposta” dependem de harness/configuração a confirmar no diff; não são evidência de que o comando existe hoje.

| ID | Área | Cenário e ação | Tipo | Comando/ponto de execução | Esperado | Bloqueia se |
|---|---|---|---|---|---|---|
| UXV-01 | Layout | Abrir cada tela do diff e comparar antes/depois em viewport desktop | Visual manual + screenshot | Capturas antes/depois no mesmo SHA base e no SHA do diff; proposta: runner visual do repo | Hierarquia estável, sem sobreposição, corte ou alinhamento quebrado | Qualquer região ilegível, sobreposta ou sem referência antes/depois |
| UXV-02 | Sidebars | Expandir, recolher, navegar, rolar e renderizar conteúdo longo nas sidebars esquerda e direita | Visual + interação | Mesmo fluxo de UXV-01; proposta: teste de componente/DOM | Ambas acessíveis, prioridade visual preservada, scroll próprio consistente | Sidebar ausente, inalcançável, sobreposta ou usando scroll nativo em qualquer uma das duas |
| UXV-03 | Paleta | Levantar tokens de cor, contraste e estados hover/focus/active/disabled | Visual + estático | Revisão do diff de tokens/CSS; proposta: checagem automatizada de contraste | Paleta justificada no documento do Designer; texto e controles legíveis | Cor sem justificativa, contraste insuficiente ou estado sem tratamento |
| UXV-04 | Animações | Abrir tela, disparar surgimento, interromper por navegação e repetir | Visual + interação | Capturas em frames inicial, médio e final; proposta: teste de reduced motion | Animação curta, sem travamento, sem acumulação e respeitando preferência de movimento | Animação longa, loop, flicker, travamento ou ausência de fallback |
| UXV-05 | Tutorial | Percorrer cada passo com clique, voltar, sair e reiniciar | Funcional + visual | Fluxo instrumentado no app; proposta: teste E2E/DOM | Cada passo mostra instrução correta, progresso e saída; nenhum modal | Passo não avança, volta quebra, saída presa, texto contraditório ou modal |
| UXV-06 | Ausência de modais | Percorrer todos os fluxos com confirmação, erro e sucesso | Funcional + estático | Revisão do diff e execução dos fluxos; proposta: varredura de elementos `dialog`/overlay | Nenhum modal de confirmação/erro/sucesso; feedback via toast/inline | Qualquer modal que bloqueie a jornada |
| UXV-07 | Toasts | Disparar sucesso, erro, aviso, carregamento e múltiplos eventos | Funcional + visual + a11y | Fluxo instrumentado; proposta: teste de componente/DOM | Toast aparece, desaparece, empilha sem perda, não esconde controles e é anunciado | Toast ausente, sobreposto, duplicado sem motivo ou não anunciado |
| UXV-08 | Logs rastreáveis | Executar login, pareamento, grants, relay, download/landing e ações de tutorial | Funcional + evidência | Correlacionar ID de operação entre UI e log do runtime; proposta: teste de integração | Cada ação relevante tem evento com identificador de correlação, sem segredo | Ação sem log, log sem correlação ou dado sensível registrado |
| UXV-09 | Controles customizados | Navegar e operar scroll, select, checkbox, botões, campos e estados vazios/carregando/erro | Visual + funcional + a11y | Revisão do diff e execução com teclado/mouse; proposta: teste de componente | Aparência própria consistente; nenhum controle nativo divergente; estados completos | Controle nativo não tratado, estado ausente ou interação impossível |
| UXV-10 | Responsividade | Repetir UXV-01 a UXV-09 em viewport amplo, médio e estreito | Visual + regressão | Matriz de screenshots por viewport; proposta: runner visual | Sem perda de conteúdo, sidebar utilizável e toasts visíveis em todos | Corte, rolagem horizontal não intencional ou sidebar inutilizável |
| UXV-11 | Acessibilidade | Navegar só com teclado; verificar foco, aria, contraste, leitor de tela e reduced motion | A11y | Inspeção manual + proposta: axe/Lighthouse quando configurado | Foco visível, ordem lógica, nomes acessíveis, erros anunciados, sem armadilha | Foco ausente, armadilha, controle inalcançável ou erro não anunciado |
| UXV-12 | Regressão funcional | Executar `pnpm lint`, `pnpm typecheck`, `pnpm test:ops` e suítes existentes de API/shared/desktop no checkout exato | Static + unit + integration | Comandos confirmados no `package.json`; reconfirmar no SHA de execução | Todos exit 0; zero warning no lint; contagem registrada | Qualquer failure, warning ou skip sem justificativa |
| UXV-13 | Build e segurança | Executar checks e builds confirmados no checkout exato | Static + build | `pnpm check:lines`, `pnpm check:bundle`, `pnpm check:tauri-security`, `pnpm check:notices`, `pnpm check:api-deploy`, `pnpm check:versions`, `pnpm build:api`, `pnpm build:desktop` | Todos exit 0; artefatos listados; nenhuma regra de CSP/rota/âncora violada | Qualquer exit diferente de 0 ou artefato ausente |
| UXV-14 | Rotas e âncoras | Abrir `/site`, `/download`, `/download/info`, `/docs` e âncaras preservadas; checar nonce CSP | Smoke + regressão | Comando/ambiente de execução a confirmar no diff; proposta: smoke automatizado | Rotas e âncoras respondem; CSP com nonce permanece válida | Rota quebrada, âncora ausente, nonce estático ou CSP regressiva |

## 5. Critérios de screenshot antes/depois

- Mesmo SHA de referência (`27ae595`), mesmo viewport, mesma escala de dispositivo, mesmo idioma, mesmos dados descartáveis e mesma sequência de ações.
- Registrar lado a lado: antes, depois e diff; nome incluir ID do cenário e viewport.
- Aprovar somente mudança intencional de layout, cor, animação, tutorial, sidebar, toast e controle.
- Rejeitar mudança não explicada em rota, âncora, texto de erro, contraste, foco ou footprint de segredo em log.
- Anexar PNG (ou formato nativo do runner), tamanho, SHA-256 e caminho estável; não colar segredos em anotação de imagem.

## 6. Gates de regressão

1. **Gate visual:** UXV-01 a UXV-04, UXV-07, UXV-09 e UXV-10 com capturas revisadas.
2. **Gate funcional:** UXV-05, UXV-06, UXV-08, UXV-12 e UXV-13 com exit 0 e contagens registradas.
3. **Gate de compatibilidade:** UXV-14 sem alteração não autorizada de rota, âncora ou CSP.
4. **Gate de acessibilidade:** UXV-11 sem bloqueio e com skips justificados.
5. **Gate final:** todos os gates acima PASS no diff revisado; nenhuma ação externa executada; Fiscal/QA revisam evidência antes de recomendação de aceite.

## 7. Evidência esperada por execução

```text
ID: MAD-UX-REVOL-2026 / UXV-<número>
STATUS: PASS | FAIL | BLOQUEADO
UTC_INICIO: <UTC ISO 8601>
UTC_FIM: <UTC ISO 8601>
SHA_BASE: 27ae59517fb662352eb60adbb3d0c39c48ebc54e
SHA_EXECUTADO: <hash lido com git rev-parse HEAD>
DIR: <diretório>
COMANDO: <comando exato>
EXIT_CODE: <código>
RESULTADO: passed=<n> failed=<n> skipped=<n>
ARTEFATOS: <caminhos, tamanhos e SHA-256>
OBSERVACOES: <motivos de skip; nenhum segredo>
```

## 8. Riscos e próximo passo

- Riscos: não há implementação ou harness validado nesta tarefa; capturas e comandos propostos podem não existir no SHA final; reforma visual pode alterar rotas, âncoras ou CSP; animações e toasts podem prejudicar acessibilidade; logs podem vazar dados se não houver redação.
- Próximo passo: QA e Maestro revisarem `UX-REVOLUTION.md` em conjunto com esta matriz; Maestro delegar implementação em worktree isolado, uma frente por vez; Montador executar esta matriz e devolver evidência; QA/Fiscal revisarem antes de qualquer recomendação de aceite.
