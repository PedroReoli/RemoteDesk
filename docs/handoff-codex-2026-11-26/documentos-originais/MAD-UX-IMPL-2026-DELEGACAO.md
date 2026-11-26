# RemoteDesk — delegação formal de implementação visual

ID: `MAD-UX-IMPL-2026-VISUAL-01`  
Projeto: RemoteDesk  
Repositório: `PedroReoli/RemoteDesk`  
Base autorizada: `origin/master @ 27ae59517fb662352eb60adbb3d0c39c48ebc54e`  
Pai: `MAD-UX-IMPL-2026`  
Data: 2026-11-24  
Responsável: Designer  
Executor: um Montador deste canal — preferência `Montador B`; substituto `Montador C` se B estiver ocupado  
Status: delegação formal; nenhuma implementação executada por este documento

## 1. Objetivo

Implementar, em worktree isolado, a frente visual descrita em `UX-REVOLUTION.md` e verificável por `UX-REVOLUTION-QA.md`: shell com sidebars esquerda/direita, animações curtas, paleta âmbar/jade/ciano sobre grafite justificada, feedback sem modais, tutorial clicável passo a passo, CSS próprio para scroll/select/checkbox e controles, toasts e logs com correlação e redação de segredos.

Esta delegação autoriza edição local no worktree e execução de comandos locais. Não autoriza push, merge, PR, deploy, migração, permissões, segredos, mudança de contratos ou ação externa.

## 2. Escopo

1. Criar a fundação visual reutilizável do app desktop sem mudar regras de negócio:
   - tokens em `styles/tokens.css`, movimento em `styles/motion.css`, controles em `styles/controls.css`, sidebars em `styles/sidebars.css` e toasts em `styles/toasts.css`;
   - DTOs em `types/uiEvents.ts`, `types/tutorial.ts`, `types/toast.ts` e `types/layout.ts`;
   - hooks em `hooks/useTutorial.ts`, `hooks/useToasts.ts`, `hooks/useSidebarLayout.ts`, `hooks/useOperationLog.ts` e `hooks/useMotionPreference.ts`;
   - serviços locais em `services/uiEventLog.ts`, `services/toastDispatcher.ts` e `services/tutorialProgress.ts`.
2. Montar o shell em `components/AppShell.tsx`, `components/LeftSidebar.tsx`, `components/RightSidebar.tsx`, `components/ToastViewport.tsx` e `components/TutorialCoachmark.tsx`, cada um com CSS/modules próprio.
3. Ajustar `SupportApp.tsx` apenas para compor o shell e preservar as seis páginas atuais (`receive`, `provide`, `connections`, `history`, `settings`, `advanced`) e as ações existentes.
4. Aplicar a paleta do plano com papéis semânticos; nunca espalhar hexadecimais pelos componentes. Tema claro e escuro devem existir sem troca automática não solicitada.
5. Manter a ação de parada de sessão no cabeçalho/rodapé do conteúdo, nunca apenas na sidebar direita.
6. Tutorial com sete passos, faixa/painel lateral ancorado, botões Anterior/Próximo/Pular/Concluir, reinício, retorno de foco ao gatilho e nenhum `role="dialog"`, backdrop ou bloqueio de ponteiro.
7. Toasts: cinco tipos, fila máxima de três, ID de operação sem duplicação, regiões `aria-live` apropriadas e nenhuma cobertura da ação de parada.
8. Logs locais: oito campos por evento, os 14 eventos obrigatórios do plano, mesmo `correlationId` no toast e no log quando aplicável, e redação dos nomes sensíveis listados no plano.
9. Sobrescrever aparência de scroll, select, checkbox e demais controles mantendo semântica nativa, operação por teclado, estados completos e alvos de pelo menos 24×24 px.
10. Cobrir a mudança com os testes novos listados em `UX-REVOLUTION.md` §8, sem concentrar responsabilidades.

## 3. Fora de escopo

- Não alterar `main/master`, branches de outra frente, PRs, tags, history ou remote.
- Não usar worktree antigo de frente pausada sem reancoragem explícita nesta SHA.
- Não abrir PR, fazer push, deploy, migração, DNS, permissões, segredos, instalação ou assinatura.
- Não adicionar dependência, trocar stack, mexer em CSP/nonce, rotas `/site`, `/download`, `/download/info`, `/docs`, âncoras `#comparativo`/`#faq` ou `LANDING_CANONICAL_PATH`.
- Não modificar `services/support.ts`, `services/apiClient.ts`, `services/relay.ts`, `services/tauriIpc.ts`, contratos de API/IPC, regras de autenticação, consentimento, expiração ou relay.
- Não alterar `packages/api/**`, `docs/**`, arquivos `UX-*.md` desta pasta compartilhada, `UX-FRONTEND.md`, `UX-REVOLUTION.md` ou `UX-REVOLUTION-QA.md`.
- Não transformar toast em modal disfarçado, não usar avanço automático no tutorial, não usar loop/parallax/glow pulsante e não registrar segredo em log.
- Não declarar `PASS` sem comando executado, exit code e artefato; runtime ausente é `BLOQUEADO`.

## 4. Arquivos permitidos

Criação permitida somente sob `apps/desktop/src/`:

- `components/AppShell.tsx`, `components/LeftSidebar.tsx`, `components/RightSidebar.tsx`, `components/ToastViewport.tsx`, `components/TutorialCoachmark.tsx`, com CSS/modules correspondentes.
- `components/ui/OverlayScrollbar.tsx`, `components/ui/DesignSelect.tsx`, `components/ui/DesignCheckbox.tsx`, com CSS/modules correspondentes quando necessário.
- `hooks/useTutorial.ts`, `hooks/useToasts.ts`, `hooks/useSidebarLayout.ts`, `hooks/useOperationLog.ts`, `hooks/useMotionPreference.ts`.
- `services/uiEventLog.ts`, `services/toastDispatcher.ts`, `services/tutorialProgress.ts`.
- `types/uiEvents.ts`, `types/tutorial.ts`, `types/toast.ts`, `types/layout.ts`.
- `styles/tokens.css`, `styles/motion.css`, `styles/controls.css`, `styles/sidebars.css`, `styles/toasts.css`.
- `test/tutorialFlow.test.tsx`, `test/toastQueue.test.tsx`, `test/uiEventLog.test.ts`, `test/controlsA11y.test.tsx`, `test/sidebarLayout.test.tsx`, `test/motionTokens.test.ts`, `test/paletteContrast.test.ts`.
- Evidências locais do worktree em `apps/desktop/src/test/evidence/MAD-UX-IMPL-2026-VISUAL-01/`.

Ajuste mínimo permitido:

- `apps/desktop/src/SupportApp.tsx` — apenas composição do shell e passagem de props já existentes.
- `apps/desktop/src/styles/globals.css` — apenas importar os arquivos novos e preservar `prefers-reduced-motion`.
- `apps/desktop/src/components/ui/checkbox.tsx` e `apps/desktop/src/components/ui/select.tsx` — apenas aplicar as novas classes/tokens sem alterar API dos componentes.

Qualquer arquivo fora desta lista exige delegação formal nova. Nenhum arquivo de código pode ultrapassar 750 linhas; ao aproximar-se de 500, dividir.

## 5. Dependências

- Planos já publicados: `UX-REVOLUTION.md` (19.042 bytes/192 linhas, SHA-256 `989c99be83c49d0e9c2994e14205cb73971cf6c27a47e10cb58cc33214543330`) e `UX-REVOLUTION-QA.md` (11.486 bytes/99 linhas, SHA-256 `ef0e89b72f266402d6f486f511883a5150f027574bf0e34fb092530a6a17a305`), ambos em `/var/lib/openbot/OpenBot/Shared/RemoteDesk/sprints/2026-11-24/`.
- Base confirmada por leitura no SHA `27ae595...`: `SupportApp.tsx`, `SupportReceive.tsx`, `SupportProvide.tsx`, `SupportWorkspace.tsx`, `components/ui/{checkbox,select}.tsx`, `styles/globals.css`, diretórios `components/`, `hooks/`, `services/`, `styles/`, `test/`, `package.json` da raiz e de `apps/desktop`. Não existe `types/` neste SHA; a criação é permitida por esta frente.
- Worktree novo, criado pelo Montador a partir da SHA fixada, com branch temporário próprio. Usar pnpm 10.33.0 e Node >=24 quando disponíveis; se faltarem, registrar `BLOQUEADO` em vez desimular verde.
- Comandos confirmados no SHA: raiz `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:lines`, `pnpm check:bundle`, `pnpm check:tauri-security`; desktop `pnpm --filter @remotedesk/desktop lint`, `typecheck`, `test`, `build`. Outros comandos da matriz QA precisam ser reconfirmados no checkout exato antes do uso.
- Esta frente antecipa elementos de `UX-DS-01`/`UX-SHELL-02` do `UX-FRONTEND.md`; em conflito de critério, `UX-REVOLUTION.md` prevalece somente para os elementos novos aqui listados e o Designer deve ser chamado antes de qualquer mudança silenciosa.

## 6. Prazo

Até 4 horas após o Montador confirmar o recebimento, com entrega interrompida e reporte de `BLOQUEADO` se faltar runtime, worktree limpo na SHA, harness ou autorização. Se o prazo não puder ser cumprido, devolver status real com o que já foi verificado; não pedir extensão implícita.

## 7. Critério de aceite mensurável

1. Paleta: 100% dos pares texto/fundo efetivos com `contrastRatio >= 4.5:1`; texto grande e ícones/controles `>= 3:1`; tabela de pares e comando anexados.
2. Tema claro/escuro: todas as telas principais capturadas nos dois temas; nenhum texto ou borda desaparece; nenhuma troca automática.
3. Layout: token de espaço em pelo menos 95% das novas declarações de `padding`, `gap` e `margin`; duas `aside` nomeadas em todas as páginas; sem sobreposição em 1280×800, 1024×768 e 900×600.
4. Movimento: 100% das animações novas `<= 240 ms`, sem loop; com `prefers-reduced-motion`, duração efetiva `<= 0.01ms` sem perda de informação.
5. Tutorial: 7 passos por clique; voltar, pular e reiniciar funcionam; zero `role="dialog"`/backdrop no roteiro; foco volta ao gatilho em 100% dos encerramentos.
6. Controles: scroll, select, checkbox e campos nos estados normal, hover, focus, disabled, erro e selecionado; 100% preserva semântica/teclado; alvos `>= 24×24 px`.
7. Toasts: 5 tipos em fluxo real; máximo 3 visíveis; nenhum ID duplicado; fechamento por botão e teclado; nenhum toast cobre parada de sessão.
8. Logs: 100% dos 14 eventos com os 8 campos; correlação visível quando aplicável; varredura automatizada com zero nomes sensíveis e zero valores de teste realistas.
9. Compatibilidade: rotas/âncoras/`LANDING_CANONICAL_PATH`/nonce CSP intactos; `pnpm check:bundle` e `pnpm check:tauri-security` exit 0.
10. Qualidade: comandos confirmados acima com exit 0, `failed=0`, `skipped` justificado, UTC inicial/final e diretório registrados. `PASS` exige evidência; ausência é `BLOQUEADO`.
11. Estrutura: nenhum arquivo de código acima de 750 linhas; nenhum hook com JSX; nenhum componente com HTTP/IPC ou máquina de estado complexa; nenhum serviço importando componente.

## 8. Evidência esperada

- Caminho do worktree, branch temporário, `git rev-parse HEAD`, `git status --short` inicial/final e `git diff --stat`.
- Antes/depois por tela e tema no mesmo SHA, viewport, escala, idioma e dados descartáveis; PNG com caminho, tamanho e SHA-256.
- Tabela de contraste com pares reais, versão do cálculo e comando executado.
- Mapa de arquivos criados/alterados com contagem de linhas e prova de separação por pasta.
- Sequência de capturas do tutorial completo, incluindo volta, saída e reinício.
- Matriz de toasts por tipo, foco e posição em 1280×800 e 900×600.
- Amostras de log com `correlationId` correspondente e relatório de redação sem achados.
- Para cada comando: diretório, UTC inicial/final, comando exato, exit code, saída relevante e `passed/failed/skipped`.
- Matriz final ligando ID, critério 1–11, resultado `PASS`/`FAIL`/`BLOQUEADO`, evidência e responsável pela revisão.
- Retorno ao Designer com Status, Resultado, Evidência, Riscos e Próximo passo. Nenhum push, merge, PR, deploy, permissão ou segredo executado.

## 9. Verificação do Designer antes da execução

- Os dois planos foram relidos nesta data; hashes e tamanhos conferem com os registros do canal.
- Os arquivos de base e diretórios listados existem no SHA `27ae595...` por leitura via GitHub MCP; não foi executado build/teste nesta delegação.
- Riscos: renders, contraste efetivo, leitor de tela e harness ainda não provados; reforma pode regredir foco, sidebars, toasts, logs, rotas ou nonce CSP.
- Próximo passo: Montador confirmar recebimento e executar; Designer revisa o retorno, QA/Fiscal validam, Maestro consolida. Autorização humana expressa continua necessária para qualquer ação externa.
