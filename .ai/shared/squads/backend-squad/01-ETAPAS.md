# Etapas de Implementação — Frontend RemoteDesk

## Fase 0 — Spike (provar antes de produto)
- Provar hbbs/hbbr + captura + instalador (1 dia).
- Saída: binário mínimo que captura e envia 1 frame.

## Fase 1 — Motor de captura (corrigir pipeline)
- Unificar pipeline de frame (matar rAF zumbi).
- Adicionar instrumentação (frames capturados/descartados, bytes/frame, encode ms).
- Dirty rectangles ou documentar ausência.
- Cursor remoto ou overlay local.

## Fase 2 — UI e acessibilidade
- prefers-reduced-motion no globals.css.
- aria-live para todos os 8 estados + qualidade reduzida.
- Foco visível no canvas (remover focus:outline-none).
- Wheel remoto com acumulador (trackpad).

## Fase 3 — Contraste e tokens
- Documentar danger/info/success; decidir warning.
- Remover hex soltos (#0F273F) de RemoteCanvasViewer.tsx e useRemoteViewer.ts.
- Alinhar docs/02 com código (8 vs 11 tokens).

## Fase 4 — Documentação
- Criar docs/README.md (índice).
- Criar PROJECT.md com os 16 FEATs.
- Unificar TEST_INFRA/TEST_READY.
- Corrigir números (35→43 arquivos, 60+34=94 testes).
- .gitattributes com eol=lf.
- Cabeçalho padrão nos 7 .md.

## Fase 5 — Infra e CI
- Criar .github/workflows (CI).
- Remover gen/schemas do índice ou adicionar ao .gitignore.
- Push autorizado por Pedro.
