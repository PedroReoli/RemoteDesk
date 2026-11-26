# RemoteDesk — Plano de Sprints Frontend/UX/Landing

Task: `MAD-RETRY-UX`  
IDs preservados: `MAD-DOC-UX` / `20c7972a-86ca-4071-99a1-052ce128dbe6`; retomada cancelada `58a25f59-5b40-4a06-84a1-4c90ba702aee`  
Projeto: RemoteDesk  
Repositório: `PedroReoli/RemoteDesk`  
Base obrigatória: `master @ 27ae59517fb662352eb60adbb3d0c39c48ebc54e`  
Data do plano: 2026-11-24  
Status do documento: pronto para revisão pela Arquitetura, QA, Segurança, Maestro e Frontender.

## 1. Objetivo

Transformar as lacunas de frontend, UX e landing em oito sprints ordenadas, executáveis contra o SHA informado, com fronteiras de arquivo claras, critérios de aceite, testes, evidência mínima e riscos.

Este documento **não autoriza implementação, push, merge, deploy, alteração de contratos, mudança de permissões nem leitura de segredos**. Define somente o plano que o Maestro poderá delegar posteriormente. Nenhum caminho de código foi alterado na criação deste arquivo.

## 2. Bases verificadas no SHA

- Frontend desktop em React/TypeScript: `apps/desktop/src/App.tsx` é o shell legado; `apps/desktop/src/SupportApp.tsx` é a entrada simplificada com jornadas Receber/Prestar.
- Diretórios existentes: `apps/desktop/src/components/`, `components/ui/`, `hooks/`, `services/`, `styles/`, `test/` e `apps/desktop/design-system/`.
- Não existe diretório `apps/desktop/src/types/` nem `apps/desktop/src/tests/` no SHA; novos módulos de tipo devem ser criados em `apps/desktop/src/types/` e testes em `apps/desktop/src/test/`, conforme o padrão atual.
- Estilos globais e tokens iniciais: `apps/desktop/src/styles/globals.css`; galeria de desenvolvimento: `apps/desktop/design-system/` e `apps/desktop/src/components/DesignSystem.tsx`.
- Componentes de jornada: `SupportReceive.tsx`, `SupportProvide.tsx`, `SupportConnections.tsx`, `SupportHistory.tsx`, `NativeSessionPanel.tsx` e primitivas em `components/ui/`.
- Landing e download são rotas da API: `packages/api/src/routes/landing.ts`, `routes/landing/{assets.ts,constants.ts,styles.ts}` e `routes/download.ts`.
- `landing.ts` expõe `buildLandingHtml(nonce: string)`, usa `LANDING_CANONICAL_PATH = '/site'`, preserva `/docs`, links `#comparativo`, `/download`, `/download/info`, elementos `copy-code-btn`, `file-size-badge`, `download-modal`, `close-modal-btn` e inclui `<script src="/assets/landing.js" nonce="${nonce}"></script>`.
- `server.ts` registra `helmet` com `enableCSPNonces: true`; CSP e HSTS são configurados em produção e `/docs` é o prefixo do Swagger UI.
- Documentação de origem: `docs/REVISAO-USABILIDADE-2026-11-17.md` aponta onboarding por papel, preservação de contexto, polling cancelável, menos campos técnicos, erros acionáveis, acessibilidade e janelas pequenas; `docs/SUPORTE-SIMPLIFICADO.md` registra que validação visual, instalação e sessão física não foi feita.
- Comandos reais: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:lines`, `pnpm check:bundle`, `pnpm check:tauri-security`, `pnpm build:desktop`, `pnpm --filter @remotedesk/desktop test`, `pnpm --filter @remotedesk/desktop build` e `pnpm dev:design-system`.
- Layout visual de desktop hoje usa `aside` sticky em larguras `md` e `main` com `aria-busy`; a landing possui media queries em 980 px, 860 px, 620 px e `prefers-reduced-motion`.

## 3. Regras obrigatórias de separação

1. Nenhum arquivo monolítico. Cada frente de implementação deve separar: `components/`, `hooks/`, `services/`, `types/`, `styles/` e `test/`.
2. Componente renderiza e recebe props; não concentra regra de negócio, acesso HTTP, máquina de estado complexa nem CSS extenso.
3. Hook complexo fica em `hooks/`, com nome `use*.ts`; integração HTTP/IPC em `services/`; DTO, enum e contrato de UI em `types/`.
4. CSS de componente em arquivo próprio correspondente, por exemplo `SupportReceive.tsx` + `SupportReceive.module.css`. Styles globais só para tokens, reset e regras realmente compartilhadas.
5. Teste fica em `apps/desktop/src/test/`; teste de rota pública fica ao lado da suíte da API ou em `scripts/e2e/`, conforme o caso.
6. Limite máximo de 750 linhas por arquivo de código; ao aproximar-se de 500 linhas, dividir antes de continuar.
7. Rotas `/site`, `/download`, `/docs`, âncoras existentes e nonce CSP são contrato de compatibilidade: não renomear, remover ou substituir por caminho estático sem aprovação.
8. Toda mudança futura acontece em worktree/branch local isolado. `master`, PRs, push, merge, deploy, permissões e segredos permanecem intactos até autorização específica.
9. Evidência "visual aprovada" exige captura ou comparativo real; HTTP 200, lint verde ou presença de `aria-*` não provam usabilidade.
10. Teste pulado por runtime ausente não conta como aprovado; registrar comando, horário UTC, `exit code`, `passed/failed/skipped` e motivo.

## 4. Ordem das sprints

```mermaid
flowchart LR
  UX-DS-01 --> UX-SHELL-02
  UX-DS-01 --> UX-STATE-03
  UX-SHELL-02 --> UX-ONB-04
  UX-STATE-03 --> UX-ONB-04
  UX-DS-01 --> UX-RESP-05
  UX-ONB-04 --> UX-A11Y-06
  UX-RESP-05 --> UX-A11Y-06
  UX-DS-01 --> UX-SITE-07
  UX-SITE-07 --> UX-CMP-08
  UX-A11Y-06 --> UX-CMP-08
```

| ID | Frente | Dependência | gate de saída |
|---|---|---|---|
| `UX-DS-01` | Tokens compartilhados e fundação visual | Nenhuma | Tokens únicos, galeria e testes de estilo provados |
| `UX-SHELL-02` | Shell desktop e navegação por papel | `UX-DS-01` | Entrada padrão, navegação e foco validados |
| `UX-STATE-03` | Loading, empty, error e success | `UX-DS-01` | Quatro estados com semântica e captura validados |
| `UX-ONB-04` | Onboarding Receber/Prestar | `UX-SHELL-02`, `UX-STATE-03` | Jornadas completas, contexto preservado e erros acionáveis |
| `UX-RESP-05` | Responsividade e janelas pequenas | `UX-DS-01` | Layout útil em 1024×768, 900×600 e 768×600 |
| `UX-A11Y-06` | Acessibilidade e movimento | `UX-ONB-04`, `UX-RESP-05` | Teclado, leitor de tela, foco e movimento verificados |
| `UX-SITE-07` | Landing/site e download | `UX-DS-01` | Rotas, âncoras, nonce e downloads preservados |
| `UX-CMP-08` | Comparativo visual e fechamento | `UX-SITE-07`, `UX-A11Y-06` | Antes/depois revisionável, sem regressões de rotas ou a11y |

## 5. Sprints

### UX-DS-01 — Tokens compartilhados e fundação visual

- **Objetivo:** unificar cores, espaçamento, tipografia, radius, sombra, foco e movimento entre desktop e landing sem alterar comportamento de rotas.
- **Dependências:** nenhuma. Origem: `apps/desktop/src/styles/globals.css`, `apps/desktop/tailwind.config.js`, `apps/desktop/design-system/`, `apps/desktop/src/components/DesignSystem.tsx` e `packages/api/src/routes/landing/styles.ts`.
- **Arquivos permitidos/alvo:** criar `apps/desktop/src/types/theme.ts`, `apps/desktop/src/styles/tokens.css`, `apps/desktop/src/components/DesignSystem.module.css`, `apps/desktop/src/test/themeTokens.test.ts`; ajustar apenas `globals.css`, `tailwind.config.js`, `design-system/index.html`, `design-system/main.tsx`, `DesignSystem.tsx` e `landing/styles.ts`. Não alterar `landing.ts`, `server.ts`, `download.ts`, `SupportApp.tsx` nem regras de negócio.
- **Fora de escopo:** trocar identidade visual sem aprovação, remover tokens existentes usados por outros componentes, introduzir biblioteca nova, alterar CSP, contratos ou comportamento de download.
- **Critério de aceite:** um conjunto nomeado de tokens atende desktop e landing; estados de foco visíveis; `prefers-reduced-motion` preservado; nenhuma cor crítica de erro, sucesso ou aviso seja usada apenas por cor; galeria mostra todos os tokens; arquivos permanecem abaixo de 750 linhas e responsabilidades separadas.
- **Testes visuais/automatizados:** `pnpm --filter @remotedesk/desktop test`, `pnpm --filter @remotedesk/desktop build`, `pnpm check:bundle`, `pnpm check:lines`; abrir `pnpm dev:design-system` e capturar galeria em tema padrão, foco por teclado e reduced motion.
- **Evidência esperada:** diff dos tokens; captura da galeria; lista de tokens removidos/renomeados, com prova de que não reste uso; comandos com UTC e `exit code`; `passed/failed/skipped`.
- **Riscos:** duplicar tokens entre Tailwind e CSS da landing; quebrar contraste em tema escuro; remover variável ainda usada; confundir cor de sucesso com disponibilidade de sessão.

### UX-SHELL-02 — Shell desktop e navegação por papel

- **Objetivo:** tornar o shell simplificado previsível, com ponto de entrada estável, navegação Receber/Prestar coerente, cabeçalho, foco ao trocar página e separação clara entre operador autenticado e sessão remota ativa.
- **Dependências:** `UX-DS-01`. Base: `apps/desktop/src/SupportApp.tsx`, `App.tsx`, `components/SupportWorkspace.tsx`, `components/ui/button.tsx`.
- **Arquivos permitidos/alvo:** extrair para `components/shell/AppShell.tsx`, `components/shell/SupportNav.tsx`, `components/shell/ShellHeader.tsx`, com CSS por componente; estado de navegação em `hooks/useSupportNavigation.ts`; preferência em `services/supportPreferences.ts`; tipos em `types/navigation.ts`; testes em `test/supportShell.test.tsx`; ajuste mínimo em `SupportApp.tsx`. Não tocar regras de autenticação, Tauri, relay nem contratos.
- **Fora de escopo:** mudar a entrada padrão sem decidir o destino do shell legado; mesclar `App.tsx` e `SupportApp.tsx` em um arquivo; alterar papéis do servidor; mover preferência de modo prestador para fora de `localStorage` sem aprovação de contrato.
- **Critério de aceite:** Receber suporte é o ponto de partida comum; Prestar suporte, Histórico, Configurações e Computadores autorizados aparecem conforme o modo prestador; item ativo usa `aria-current`; troca de página move foco para o título; shell legado continua acessível apenas pela escolha explícita atual; nenhum arquivo passa de 750 linhas.
- **Testes visuais/automatizados:** testes de renderização e navegação em `test/supportShell.test.tsx` e `test/supportFlows.test.tsx`; `pnpm --filter @remotedesk/desktop test`, `pnpm typecheck`, `pnpm lint`; captura da navegação nos modos prestador desligado e ligado.
- **Evidência esperada:** mapa antes/depois da árvore de navegação; capturas dos dois modos; saída dos testes com contagem; prova de que `SupportApp.tsx` perdeu responsabilidade extraída sem alterar contratos.
- **Riscos:** duplicar navegação legada e simplificada; esconder ação de parada; perder preferência local; alterar fluxo de consentimento nativo por acidente.

### UX-STATE-03 — Loading, empty, error e success

- **Objetivo:** padronizar os quatro estados da interface com texto acionável, semântica acessível e sem permitir interpretação de carregamento como sucesso.
- **Dependências:** `UX-DS-01`. Pode correr em paralelo com `UX-SHELL-02`.
- **Arquivos permitidos/alvo:** criar `components/feedback/LoadingState.tsx`, `EmptyState.tsx`, `ErrorState.tsx`, `SuccessState.tsx`, `components/feedback/Feedback.module.css`, `hooks/useAsyncViewState.ts`, `types/viewState.ts`, `test/viewStates.test.tsx`; adaptar pontos de `SupportReceive.tsx`, `SupportProvide.tsx`, `SupportConnections.tsx`, `SupportHistory.tsx` e `App.tsx`. Não mudar `services/*` nem mensagens de erro da API.
- **Fora de escopo:** disfarçar erro como aviso; usar spinner sem `role="status"`/`aria-live`; apagar detalhes técnicos de auditoria; transformar estados em arquivo único; mudar contrato de erro.
- **Critério de aceite:** todo carregamento informa o que está acontecendo; lista vazia diz o que fazer; erro traz causa compreensível e próxima ação; sucesso afirma exatamente o que foi concluído; `aria-busy`, `role="status"` e `role="alert"` são usados conforme o estado; estados são componentes reutilizáveis e testados.
- **Testes visuais/automatizados:** testes unitários para cada estado e para transição `idle → loading → success/error`; asserções de `role`, texto visível e `aria-live`; capturas dos quatro estados na galeria de design; `pnpm --filter @remotedesk/desktop test`.
- **Evidência esperada:** matriz estado × componente × mensagem; capturas nomeadas; saída dos testes com contagem; diff provando reuso dos componentes nos fluxos de Receber, Prestar, conexões e histórico.
- **Riscos:** erro de rede virar aprovação implícita; estado de sucesso sugerir sessão ativa quando apenas pedido foi criado; duplicar textos; perder detalhe necessário para suporte.

### UX-ONB-04 — Onboarding Receber/Prestar

- **Objetivo:** implementar o desenho das duas jornadas com linguagem simples, etapas numeradas, contexto do pedido preservado, atualização cancelável da decisão e saída clara.
- **Dependências:** `UX-SHELL-02`, `UX-STATE-03`; requisitos de `docs/SUPORTE-SIMPLIFICADO.md` e `docs/REVISAO-USABILIDADE-2026-11-17.md`.
- **Arquivos permitidos/alvo:** dividir `SupportReceive.tsx` e `SupportProvide.tsx` em `components/onboarding/ReceiveSteps.tsx`, `ProvideSteps.tsx`, `CodePanel.tsx`, `DecisionPanel.tsx`, `JourneyFooter.tsx`; lógica em `hooks/useReceiveJourney.ts`, `hooks/useProvideJourney.ts`, `hooks/useDecisionPolling.ts`; tipos em `types/onboarding.ts`; estilos por componente; chamadas de API apenas em `services/support.ts` e `services/apiClient.ts`; testes em `test/onboardingReceive.test.tsx`, `test/onboardingProvide.test.tsx`, `test/supportFlows.test.tsx`.
- **Fora de escopo:** alterar o código de uso único, geração, hash, DPAPI, consentimento nativo, contratos de API, TTL de pedido ou permissões; transformar polling em aprovação automática; salvar token/código em `localStorage`; fundir as duas jornadas.
- **Critério de aceite:** Receber mostra gerar/enviar código, aguardar decisão, revisar identidade no diálogo Windows e encerrar; Prestar mostra colar código, enviar pedido, aguardar decisão e acompanhar resultado; navegação não descarta pedido ativo; polling é limitado, cancelável e sinaliza falha; campos técnicos ficam recolhidos em detalhes; saída e parada permanecem visíveis.
- **Testes visuais/automatizados:** testes de fluxo para código inválido, pedido pendente, aprovação, recusa, expiração, erro de rede e troca de página; verificar uma única requisição por ciclo; `pnpm --filter @remotedesk/desktop test`, `pnpm typecheck`; ensaio visual com capturas em cada etapa.
- **Evidência esperada:** storyboard das duas jornadas; capturas rotuladas; saída dos testes; medição do intervalo de atualização; prova de que o contexto sobrevive à navegação.
- **Riscos:** fluxo parecer pronto sem sessão física validada; decisão duplicada; exposição de código na interface ou logs; expectativa de acesso desassistido; dependência de API incompatível com o SHA.

### UX-RESP-05 — Responsividade e janelas pequenas

- **Objetivo:** manter tarefas críticas utilizáveis em janelas pequenas do Windows e em larguras intermediárias, sem esconder consentimento, parada de sessão ou navegação.
- **Dependências:** `UX-DS-01`. Deve alimentar `UX-A11Y-06`.
- **Arquivos permitidos/alvo:** criar `hooks/useViewportLayout.ts`, `components/layout/ResponsiveShell.tsx`, `components/layout/ResponsiveNav.tsx`, `types/layout.ts`, `styles/responsive.css` e `test/responsiveLayout.test.tsx`; ajustar CSS dos componentes de shell, feedback e onboarding já extraídos. Não alterar lógica de IPC, serviços, landing ou contratos.
- **Fora de escopo:** esconder ações críticas atrás de menus não testados; criar layout móvel touch-first sem demanda; mudar breakpoint da landing sem evidência; usar CSS inline extenso.
- **Critério de aceite:** em 1024×768, 900×600 e 768×600, Receber/Prestar, erro e parada da sessão permanecem alcançáveis sem rolagem horizontal da página; tabelas complexas recebem rolagem local rotulada; headings não truncam informação crítica; zoom 125% e 150% preservam a ação principal; nada depende somente de hover.
- **Testes visuais/automatizados:** capturas nos três tamanhos e nos dois níveis de zoom; testes de classe/layout em `test/responsiveLayout.test.tsx`; `pnpm --filter @remotedesk/desktop test`, `pnpm lint`; checagem manual de ausência de `overflow-x` no documento.
- **Evidência esperada:** tabela largura × fluxo × resultado; capturas com dimensão visível; saída dos testes; lista de exceções aceitas e justificadas.
- **Riscos:** navegação lateral virar lista inalcançável; modal de download ou diálogo nativo ficar fora da área visível; DPI do Windows mudar o tamanho efetivo; rolagem local confundir leitor de tela.

### UX-A11Y-06 — Acessibilidade e movimento

- **Objetivo:** validar teclado, leitor de tela, foco, contraste, movimento reduzido e estados assíncronos com evidência de interação real.
- **Dependências:** `UX-ONB-04`, `UX-RESP-05`; reforça testes já existentes como `motionA11y.test.tsx`, `desktopMotionStyles.test.ts` e `sessionRendering.test.tsx`.
- **Arquivos permitidos/alvo:** criar `hooks/useFocusTrap.ts`, `hooks/useAccessibleAnnouncement.ts`, `types/accessibility.ts`, `test/accessibilityFlows.test.tsx`, `test/keyboardNavigation.test.tsx`; ajustar componentes e CSS de foco já separados; documentar roteiro em `apps/desktop/src/test/A11Y-HARNESS.md`. Não mexer em contratos, CSP, permissões ou regras de sessão.
- **Fora de escopo:** declarar conformidade sem teste com tecnologia assistiva; instalar leitor de tela ou alterar configuração global do Windows sem autorização; substituir diálogo nativo por modal web; adicionar dependência de auditoria sem aprovação.
- **Critério de aceite:** fluxo completo de Receber e Prestar funciona só com teclado; ordem de foco segue a leitura; foco visível em todos os controles; mudanças de estado são anunciadas; reduced motion elimina animações não essenciais; contraste dos estados de erro, sucesso e aviso é verificado; diálogo modal devolve foco ao gatilho.
- **Testes visuais/automatizados:** testes com teclado e asserções de foco; captura de foco visível; ensaio com Narrator ou leitor de tela equivalente, registrando versão e comando; `pnpm --filter @remotedesk/desktop test`, `pnpm lint`, `pnpm check:bundle`.
- **Evidência esperada:** checklist por fluxo; gravação ou capturas com indicação de foco; comandos e saída do leitor de tela; `passed/failed/skipped`; limitação de ambiente indicada quando não puder ser verificada.
- **Riscos:** `aria-*` correto sem anúncio útil; foco preso após diálogo; leitor de tela não disponível no ambiente; contraste aprovado apenas em captura, sem medição; regressão em `prefers-reduced-motion`.

### UX-SITE-07 — Landing/site e download

- **Objetivo:** melhorar hierarquia, legibilidade e chamadas da landing sem quebrar rotas públicas, âncoras, metadados, modal ou nonce CSP.
- **Dependências:** `UX-DS-01`. Base verificada: `landing.ts`, `landing/{assets.ts,constants.ts,styles.ts}`, `download.ts` e `server.ts`.
- **Arquivos permitidos/alvo:** `packages/api/src/routes/landing/styles.ts`, `packages/api/src/routes/landing/assets.ts`, `packages/api/src/routes/landing/constants.ts`; se HTML estrutural for inevitável, `packages/api/src/routes/landing/templates/**` com `types/landing.ts`, `services/landingMetadata.ts` e testes separados, migrando `landing.ts` para composição sem concentrar HTML. Preservar integralmente `/site`, `/download`, `/download/info`, `/docs`, `#comparativo`, `#faq`, IDs existentes usados por `assets.ts`, `LANDING_CANONICAL_PATH` e `nonce`.
- **Fora de escopo:** mudar URL pública, remover link de download ou docs, trocar texto de metadados sem revisão, trocar nonce por string fixa, desabilitar CSP/HSTS, alterar `download.ts`, prometer recurso sem implementação, mexer em segredos ou permissões.
- **Critério de aceite:** `/site` responde com canonical `/site`; todos os links internos e âncoras continuam funcionando; `/download` e `/download/info` preservam contrato; `/docs` continua acessível; `landing.js` mantém `nonce` igual ao da resposta; modal, copiar código e badge de tamanho funcionam; layout passa por 1280 px, 980 px, 860 px e 620 px; nenhum arquivo passa de 750 linhas.
- **Testes visuais/automatizados:** suíte da API para `/site`, `/download/info`, cabeçalho CSP, nonce único por requisição e presença das rotas/âncoras; teste do script da landing para copiar código e abrir/fechar modal; capturas da landing nos quatro breakpoints; `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm check:bundle`.
- **Evidência esperada:** matriz rota/âncora/resultado antes e depois; resposta de headers sem expor segredo; capturas por breakpoint; saída dos testes; diff provando separação de HTML, estilo, script, constantes e testes se houver reestruturação.
- **Riscos:** CSP bloquear script por nonce divergente; canonical ou OpenAPI quebrar; link de download apontar para recurso inexistente; CSS da landing duplicar tokens do desktop; mudança de texto gerar promessa comercial não aprovada.

### UX-CMP-08 — Comparativo visual e fechamento

- **Objetivo:** consolidar antes/depois de desktop e landing, revisar regressões visuais e funcionais, e produzir pacote de evidência para decisão do Maestro.
- **Dependências:** `UX-SITE-07`, `UX-A11Y-06`.
- **Arquivos permitidos/alvo:** somente documentação da sprint: `docs/UX-VISUAL-COMPARISON-2026-11-24.md`, capturas em `docs/evidence/ux/`, lista de verificação em `apps/desktop/src/test/VISUAL-HARNESS.md` e ajustes documentais nos arquivos `UX-*.md` desta pasta compartilhada. Não alterar componentes, serviços, rotas, estilos, contratos nem configuração de segurança nesta sprint.
- **Fora de escopo:** aprovar produção, fazer deploy, mesclar código, reabrir PRs antigos, prometer validação física não realizada, apagar capturas antigas sem autorização.
- **Critério de aceite:** comparativo cobre shell, quatro estados, onboarding Receber/Prestar, três tamanhos de janela e landing nos breakpoints; cada imagem tem origem, SHA, data/hora UTC e comando ou procedimento que a gerou; ausências são marcadas como não verificadas; rotas e nonce seguem íntegros; pendências têm responsável sugerido e não são apresentadas como concluídas.
- **Testes visuais/automatizados:** repetir `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:lines`, `pnpm check:bundle`, `pnpm check:tauri-security`, `pnpm --filter @remotedesk/desktop test` e `pnpm build:desktop`; revisar capturas lado a lado; conferir rotas `/site`, `/download`, `/docs` e âncoras.
- **Evidência esperada:** documento de comparativo com tabelas antes/depois; caminho das capturas; comandos com UTC, `exit code` e contagem `passed/failed/skipped`; matriz final de riscos e pendências; arquivo `UX-FRONTEND.md` permanecendo como plano, não como relatório de execução.
- **Riscos:** comparativo parecer auditoria completa sem sessão física; capturas desatualizadas após nova alteração; evidência de API sem prova visual; falha de runtime impedir comandos e gerar interpretação incorreta de verde.

## 6. Gates de compatibilidade e segurança

| Item | Valor preservado | O que prova |
|---|---|---|
| Canonical | `/site` | Constante `LANDING_CANONICAL_PATH` e `<link rel="canonical">` |
| Download | `/download`, `/download/info` | Links, metadata e rota em `download.ts` |
| Documentação | `/docs` | Prefixo Swagger UI em `server.ts` e links da landing |
| Âncoras | `#comparativo`, `#faq` e destinos existentes | Navegação da landing e seção comparativa |
| Script inline/externo | `nonce="${nonce}"` em `landing.js` | `reply.cspNonce.script` e CSP com `enableCSPNonces` |
| Movimento | `prefers-reduced-motion` | CSS global e da landing |
| Separação | `components`, `hooks`, `services`, `types`, `styles`, `test` | Árvore de arquivos e diff de cada sprint |

## 7. Evidência mínima de qualquer implementação futura

- SHA inicial `27ae59517fb662352eb60adbb3d0c39c48ebc54e`, worktree/branch local, data/hora UTC de início e fim.
- Lista de arquivos criados, alterados e removidos; nenhum arquivo acima de 750 linhas.
- Comandos executados, `exit code`, saída relevante e contagem `passed/failed/skipped`; teste pulado não conta como aprovado.
- Capturas nomeadas por sprint, tamanho, fluxo e estado; comparativo antes/depois quando aplicável.
- Matriz de rotas, âncoras e nonce antes/depois para qualquer mudança na landing.
- Riscos encontrados, pendências e próximo passo; nenhuma aprovação implícita de produção.

## 8. Fora de escopo global

Implementação, push, merge, deploy, migração, alteração de permissões ou segredos, mudança de contrato sem aprovação, reabertura cega de PRs antigos e edição direta em `master`. Este documento apenas descreve o trabalho futuro; não executa nenhuma sprint.
