# RemoteDesk — Revolução visual do app Rust

Task: `MAD-UX-REVOL-2026`  
Projeto: RemoteDesk  
Repositório: `PedroReoli/RemoteDesk`  
Base autorizada: `master @ 27ae59517fb662352eb60adbb3d0c39c48ebc54e`  
Data: 2026-11-24  
Status: plano de UX/Design proposto; nenhuma implementação foi executada nesta tarefa.

## 1. Objetivo e limites

Definir a linguagem visual da reforma do app desktop: layout com duas sidebars, animações curtas de surgimento, paleta própria justificada, tutorial clicável, controles customizados, toasts, logs rastreáveis e acessibilidade verificável.

Este documento **não autoriza código, push, merge, deploy, migração, permissões, segredos nem alteração de contratos**. É a especificação para delegação futura em worktree isolado. Não substitui `UX-FRONTEND.md`; aquele permanece como plano de oito sprints de base. Em caso de conflito, este documento prevalece somente para os elementos explicitamente novos da revolução visual, e o Maestro deve registrar a decisão antes da implementação.

## 2. Base verificada no SHA

| Fato | Evidência no SHA |
|---|---|
| Entrada simplificada com páginas `receive`, `provide`, `connections`, `history`, `settings`, `advanced` | `apps/desktop/src/SupportApp.tsx` |
| Fluxos já divididos em componentes, mas ainda concentrando lógica e estado próprios | `SupportReceive.tsx` (12.844 B), `SupportProvide.tsx` (12.132 B), `SupportWorkspace.tsx` (3.749 B) |
| Estrutura existente | `apps/desktop/src/components/`, `hooks/`, `services/`, `styles/`, `test/` e `components/ui/` |
| Primitivas atuais usam aparência nativa em `input[type=checkbox]` e `select` | `components/ui/checkbox.tsx`, `components/ui/select.tsx` |
| Tokens existentes são ``--domus-*`` em HSL com `color-scheme: dark` | `apps/desktop/src/styles/globals.css` |
| Já há redução de movimento por `prefers-reduced-motion` | `apps/desktop/src/styles/globals.css` |
| Testes de movimento e renderização já existem | `desktopMotionStyles.test.ts`, `motionA11y.test.tsx`, `sessionRendering.test.tsx` |
| Galeria de desenvolvimento disponível | `pnpm dev:design-system`, `apps/desktop/design-system/`, `components/DesignSystem.tsx` |
| Comandos confirmados no `package.json` da base | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:lines`, `pnpm check:bundle`, `pnpm check:tauri-security`, `pnpm build:desktop`, `pnpm --filter @remotedesk/desktop test`, `pnpm --filter @remotedesk/desktop build` |

Não existe diretório `types/` neste SHA. A reforma deve criá-lo para DTOs de UI, eventos de log e estados de tutorial. Testes novos pertencem a `apps/desktop/src/test/`.

## 3. Referências e justificativa da paleta

| Fonte | Uso neste plano |
|---|---|
| [WCAG 2.2 — W3C](https://www.w3.org/TR/WCAG22/) | Critérios 1.4.3, 1.4.11, 2.4.7, 2.4.11, 2.5.8 e 2.3.3: contraste, não texto, foco, alvo mínimo e animação por interação |
| [Material Design 3 — Color roles](https://m3.material.io/styles/color/roles) | Uso de papéis semânticos (`primary`, `surface`, `error`) em vez de espalhar hexadecimais pelos componentes |
| [Radix Colors](https://www.radix-ui.com/colors) | Escalas de cor ajustadas para contraste; referência para a decisão de usar âmbar, jade, ciano e cinza azulado com papéis distintos |
| [Carbon Design System — Motion](https://www.carbondesignsystem.com/building-blocks/foundations/motion/overview) | Durações curtas: microinteração 90–120 ms; comunicação/toast por volta de 240 ms |
| [Carbon Design System — Notification](https://www.carbondesignsystem.com/building-blocks/core/components/notification) | Toast como notificação breve e dispensável; não deve substituir conteúdo persistente nem bloquear a jornada |
| [Fluent 2 — Layout](https://fluent2.microsoft.design/layout) | Espaçamento e hierarquia como sistema, não valores avulsos; adequado a aplicações desktop densas |

### Decisão visual

A direção escolhida é **instrumental industrial contemporâneo**: grafite profundo, superfícies em camadas, âmbar quente para ação e atenção, jade para confirmação e ciano para presença de sessão. Isso evita o aspecto “AI slop” de gradientes violeta/ciano genéricos, blobs translúcidos e cartões idênticos sem hierarquia. A identidade vem de contraste alto, linhas técnicas, numeração, densidade controlada e uso disciplinado de cor; não de efeitos decorativos.

### Tokens de cor propostos (tema escuro)

| Papel | Hex | Contraste calculado | Uso |
|---|---|---:|---|
| `canvas` | `#0A1219` | base | Fundo principal |
| `surface-1` | `#0F1B25` | — | Sidebar e painéis |
| `surface-2` | `#152532` | — | Cartões e regiões internas |
| `surface-3` | `#1C3040` | — | Seleção, hover, trilha de controle |
| `border-subtle` | `#526B7B` | 3,11:1 sobre `surface-1` | Bordas de controles (mínimo 3:1 para não texto) |
| `text-primary` | `#EDF4F7` | 16,96:1 sobre `canvas`; 15,69:1 sobre `surface-1` | Títulos e texto principal |
| `text-muted` | `#AFC2CD` | 10,26:1 sobre `canvas`; 9,49:1 sobre `surface-1` | Texto secundário |
| `accent` | `#F5B941` | 10,69:1 sobre `canvas`; 9,88:1 sobre `surface-1` | Ação primária, foco e destaques |
| `accent-strong` | `#FFD166` | — | Hover/ativo sobre `accent`, nunca texto sobre fundo claro |
| `accent-soft` | `#3B2E11` | `#F5B941` atinge 7,51:1 | Fundo de aviso persistente |
| `success` | `#4FD1A5` | 9,13:1 sobre `surface-1` | Sucesso e permissão concedida |
| `danger` | `#FF7A6E` | 6,86:1 sobre `surface-1` | Erro, recusa e parada |
| `info` | `#56C2D6` | 8,38:1 sobre `surface-1` | Sessão ativa, relay e status de rede |

Tema claro obrigatório como segunda variante, não como inversão cega: `canvas #F5F7F6`, `surface #FFFFFF`, `text #14232D` (14,92:1), `muted #4F6470` (5,76:1), `accent #7A4E00` (6,69:1), `success #096B53` (6,02:1), `danger #A62B25` (6,52:1), `info #1D5EA8` (6,06:1). Razões calculadas com a fórmula WCAG; a implementação deve repetir o cálculo nos pares efetivos de cada componente e anexar a tabela.

### Tokens de forma, espaço e movimento

- Raio: `4px` para campos e badges, `8px` para cartões, `12px` para painéis; nunca mais de `12px` salvo aprovação.
- Espaço: escala `4, 8, 12, 16, 24, 32, 48 px`; sem valores avulsos em CSS de componente.
- Borda: `1px` padrão, `2px` em foco; `outline` visível nunca é removido sem substituto equivalente.
- Duração: `120 ms` para resposta de controle, `180 ms` para entrada de painel, `240 ms` para toast; `max 240 ms`.
- Curva: `cubic-bezier(0.2, 0, 0.38, 0.9)` para entrada; saída sem “bounce” ou elasticidade.
- Distância: surgimento de `6px` no eixo Y ou `0.98 → 1` em escala; sem parallax, blur, glow pulsante, infinite loop nem troca de tema automática não pedida.
- `prefers-reduced-motion: reduce`: transição e animação efetivas `0.01ms`, sem perda de informação ou estado.

## 4. Mapa de telas e hierarquia

```text
┌──────────────┬────────────────────────────────────────┬──────────────────┐
│ Sidebar L    │ Cabeçalho: título · estado · ações      │ Sidebar D        │
│ Navegação    ├────────────────────────────────────────┤ Contexto         │
│ primária     │ Conteúdo da página                     │ · sessão         │
│ · Receber    │ · stepper/jornada                      │ · identidade     │
│ · Prestar    │ · lista/cartão/board                   │ · permissões     │
│ · Conexões   │ · estados loading/empty/error/success  │ · relay          │
│ · Histórico  │                                        │ · log resumido   │
│ · Config.    │ Rodapé de status (fixo, não modal)      │ · ajuda tutorial │
└──────────────┴────────────────────────────────────────┴──────────────────┘
```

| Tela | Conteúdo principal | Sidebar direita |
|---|---|---|
| Receber suporte | Gerar/enviar código, aguardar decisão, revisar identidade, encerrar | Snapshot do host, solicitações, status de consentimento |
| Prestar suporte | Login, colar código, enviar pedido, aguardar decisão, resultado | Identidade do prestador, sessão e permissões concedidas |
| Computadores autorizados | Lista, filtro, estado e revogação | Detalhe do item selecionado e trilha de auditoria resumida |
| Histórico | Linha do tempo com filtros e estados | Detalhe do evento, correlação e exportação quando existir |
| Configurações | Origem da API, modo prestador, preferências | Diagnóstico não sensível e estado do agente nativo |
| Ferramentas avançadas | Carregamento explícito do shell legado | Aviso de compatibilidade e sessão atual |

Regras das sidebars:

1. Esquerda é navegação persistente; direita é contexto da tarefa. Nunca trocar seus papéis entre páginas.
2. Ambas são `aside` nomeadas, com cabeçalho, região rolável própria e rodapé quando houver ação persistente.
3. A direita pode ser recolhida em janelas estreitas, mas o botão de abertura permanece visível e nomeado; nenhuma informação de segurança fica apenas nela sem equivalente no conteúdo.
4. Ação de parada da sessão permanece no cabeçalho ou rodapé do conteúdo, nunca escondida na sidebar direita.
5. Scroll, select, checkbox, radio, switch, slider, tooltip e campos devem usar CSS próprio mantendo semântica nativa por baixo. Proibido substituir por `div` sem papel, nome e estado acessíveis.

## 5. Estados

| Estado | Regra visual | Semântica |
|---|---|---|
| `idle` | Instrução inicial e próxima ação única | Texto e rótulo explícitos |
| `loading` | Progresso determinado quando houver etapa; indeterminado só quando não houver | `aria-busy`, `role="status"`, texto “o que está acontecendo” |
| `empty` | Explica ausência e oferece ação | Título, descrição e ação primária |
| `error` | Causa compreensível, código opcional em detalhes, próxima ação | `role="alert"`, ícone + texto, nunca cor sozinha |
| `success` | Afirma exatamente o que terminou, sem sugerir sessão ativa por acidente | `role="status"`; link para o próximo passo |
| `pending decision` | Contador, expiração e cancelamento | Anúncio de mudança sem flood; polling limitado e cancelável |
| `session active` | Presença ciano no cabeçalho, ação de parada sempre visível | Estado textual “Canal cifrado confirmado” quando aplicável |

## 6. Tutorial clicável

- Entrada: item “Modo tutorial” na sidebar esquerda e botão “?” nomeado no cabeçalho; ambos abrem o mesmo roteiro.
- Apresentação: faixa/painel lateral ancorado no elemento explicado, com `1 de N`, título, instrução em uma frase, botões `Anterior`, `Próximo`, `Pular` e `Concluir`. **Nenhum modal, backdrop ou bloqueio de ponteiro.**
- Elementos destacados recebem classe de realce com contorno de 2 px; o restante da interface permanece legível e interativo.
- Cada passo é acionado por clique do usuário; avanço automático por tempo é proibido.
- Passos obrigatórios: (1) navegação Receber/Prestar, (2) gerar ou colar código, (3) aprovar/recusar e verificar identidade, (4) iniciar sessão e confirmar canal cifrado, (5) usar sidebars, (6) parar sessão e consultar histórico, (7) encerrar tutorial.
- Ao sair, foco volta ao gatilho; progresso fica em preferência local não sensível e pode ser reiniciado.
- Erros do tutorial não impedem o uso do aplicativo; ausência do elemento destacado registra evento de log e mostra instrução textual equivalente.

## 7. Toasts e logging

### Toasts

- Local: canto inferior direito, empilhados, fora da área de ações críticas; em janelas estreitas, faixa inferior fixa sem cobrir parada de sessão.
- Tipos: `success`, `error`, `warning`, `info`/`loading`; cada um com ícone, texto e cor mais rótulo textual.
- Duração: `info/success 4 s`, `warning 6 s`, `error` persiste até dispensa; `loading` termina em sucesso/erro explícito.
- Fila: máximo 3 visíveis; eventos excedentes são agrupados (“+N notificações”). Nunca duplicar o mesmo ID de operação.
- Acessibilidade: região `aria-live="polite"` para sucesso/info e `assertive` apenas para erro; botão “Fechar” com nome acessível; foco não é roubado.
- Conteúdo proibido: código de uso único, token, senha, JWT, cookie, dados pessoais ou stack trace completo.

### Logs rastreáveis

- Cada ação relevante gera um evento com `eventId`, `correlationId`, `timestamp` UTC, `screen`, `action`, `outcome`, `durationMs` e `version`; quando houver request, o mesmo `correlationId` aparece no toast e no log.
- Eventos obrigatórios: abrir app, trocar página, iniciar/concluir tutorial, gerar/colar código, enviar pedido, aprovar, recusar, expirar, iniciar/parar relay, confirmar cifra, revogar permissão, erro de API/IPC e dispensar toast.
- Resultados: `started`, `succeeded`, `failed`, `cancelled`, `expired`; erro registra classe/código, nunca segredo.
- Redação obrigatória: `password`, `token`, `accessToken`, `code`, `cookie`, `authorization`, `secret`, `jwt` e campos de e-mail completos.
- Sem envio automático de log para servidor nesta frente; auditoria local e permissão de exportação dependem de escopo separado.

## 8. Separação de responsabilidades para implementação futura

| Pasta | Responsabilidade |
|---|---|
| `components/` | Apenas renderização e composição: `AppShell.tsx`, `LeftSidebar.tsx`, `RightSidebar.tsx`, `ToastViewport.tsx`, `TutorialCoachmark.tsx`, `ui/OverlayScrollbar.tsx`, `ui/DesignSelect.tsx`, `ui/DesignCheckbox.tsx` |
| `hooks/` | Estado e interação: `useTutorial.ts`, `useToasts.ts`, `useSidebarLayout.ts`, `useOperationLog.ts`, `useMotionPreference.ts` |
| `services/` | Integração e regras de aplicação: `uiEventLog.ts`, `toastDispatcher.ts`, `tutorialProgress.ts`; chamadas de API/IPC continuam nos serviços atuais |
| `types/` | DTOs e uniões: `uiEvents.ts`, `tutorial.ts`, `toast.ts`, `layout.ts` |
| `styles/` | Tokens, reset e regras globais: `tokens.css`, `motion.css`, `controls.css`, `sidebars.css`, `toasts.css` |
| CSS por componente | `LeftSidebar.module.css`, `RightSidebar.module.css`, `ToastViewport.module.css`, `TutorialCoachmark.module.css`, etc. |
| `test/` | `tutorialFlow.test.tsx`, `toastQueue.test.tsx`, `uiEventLog.test.ts`, `controlsA11y.test.tsx`, `sidebarLayout.test.tsx`, `motionTokens.test.ts`, `paletteContrast.test.ts` |

Regras: nenhum arquivo acima de 750 linhas; dividir ao aproximar-se de 500. Componente não faz HTTP/IPC nem concentra máquina de estado complexa. Hook não renderiza JSX. Serviço não importa componente. CSS inline só para valor dinâmico comprovado, nunca bloco extenso. Dependência nova exige aprovação separada; a base já tem React, Tailwind, Radix Slot e `class-variance-authority`.

## 9. Critérios de aceite mensuráveis

1. **Paleta:** 100% dos pares texto/fundo usados nos componentes com `contrastRatio >= 4.5:1`; texto grande e ícones/controles com `>= 3:1`; tabela de pares e comando de cálculo anexados.
2. **Tema claro e escuro:** todas as telas principais capturadas nos dois temas; nenhum texto ou borda de controle desaparece; nenhuma troca automática não solicitada.
3. **Layout:** token de espaço usado em pelo menos 95% das declarações de `padding`, `gap` e `margin` novas; duas sidebars nomeadas presentes em todas as páginas; nenhuma sobreposição em 1280×800, 1024×768 e 900×600.
4. **Movimento:** 100% das animações novas com duração `<= 240 ms`, sem loop infinito; com `prefers-reduced-motion`, duração efetiva `<= 0.01ms` e nenhuma informação perdida.
5. **Tutorial:** 7 passos percorridos por clique; avançar/voltar/pular/reiniciar funcionam; zero `role="dialog"` ou overlay modal no roteiro; foco retorna ao gatilho em 100% dos encerramentos.
6. **Controles:** scroll, select, checkbox e demais campos com aparência própria nos estados normal, hover, focus, disabled, erro e selecionado; 100% preserva semântica e operação por teclado; alvos clicáveis `>= 24×24 px`.
7. **Toasts:** 5 tipos disparados em fluxo real; no máximo 3 visíveis; ID de operação sem duplicação; fechamento por botão e teclado; nenhum toast cobre ação de parada.
8. **Logs:** 100% dos 14 eventos obrigatórios com os 8 campos; correlação visível no toast e no log quando aplicável; varredura automatizada encontra zero ocorrências dos nomes sensíveis listados e zero valores de teste realistas.
9. **Compatibilidade:** `/site`, `/download`, `/download/info`, `/docs`, `#comparativo`, `#faq`, `LANDING_CANONICAL_PATH` e nonce CSP permanecem intactos; `pnpm check:bundle` e `pnpm check:tauri-security` exit 0.
10. **Qualidade:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:lines`, `pnpm --filter @remotedesk/desktop test` e `pnpm --filter @remotedesk/desktop build` exit 0, com `failed=0`, `skipped` justificado e UTC/exit code registrados.

## 10. Evidência esperada

- Antes/depois por tela e tema, mesmo SHA base, viewport, escala, idioma e dados descartáveis; PNG com caminho, tamanho e SHA-256.
- Tabela de contraste com todos os pares reais, versão do cálculo e comando executado.
- Mapa de componentes/herança mostrando que nenhum arquivo ultrapassa 750 linhas e que as seis pastas foram respeitadas.
- Gravação ou sequência de capturas do tutorial completo, incluindo volta, saída e reinício.
- Matriz de toasts por tipo, estado de foco e posição em 1280×800 e 900×600.
- Amostras de log com `correlationId` correspondente; relatório de redação com zero achados de segredo.
- Comandos do critério 10 com diretório, UTC inicial/final, exit code, saída relevante e contagem `passed/failed/skipped`.
- Matriz final liên ID, critério, resultado (`PASS`/`FAIL`/`BLOQUEADO`), evidência e responsável pela revisão.

## 11. Riscos e próximo passo

- Riscos: a reforma pode virar decoração genérica se tokens e hierarquia não forem aplicados; toasts podem virar modais disfarçados; logs podem vazar segredos; sidebars podem esconder ações críticas; animações podem prejudicar movimento reduzido; o contraste calculado pode divergir do CSS efetivo; o app pode regredir rotas, âncoras ou CSP.
- Não verificado: não houve execução de build, teste, captura, leitor de tela ou sessão física nesta tarefa. A matriz QA correspondente está em `UX-REVOLUTION-QA.md` e depende de implementação futura.
- Próximo passo: Maestro/QA revisarem este documento e o plano de QA; Designer esclarecer eventuais conflitos com `UX-FRONTEND.md`; somente então delegar a implementação em worktree isolado, uma frente por vez, com os nove campos padrão e evidências acima.
