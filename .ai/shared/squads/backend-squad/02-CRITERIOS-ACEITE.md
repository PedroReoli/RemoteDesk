# Critérios de Aceite — Frontend RemoteDesk

## Fase 0
- [ ] Binário captura 1 frame e envia via IPC.
- [ ] Teste manual documentado.

## Fase 1
- [ ] Um único pipeline de decode/desenho.
- [ ] rAF do hook desligado ou ligado ao canvas real.
- [ ] setState de FPS a 1 Hz (nunca por frame).
- [ ] Instrumentação emitida a 1 Hz.
- [ ] Wheel remoto funciona com deltaY=3 (trackpad).

## Fase 2
- [ ] prefers-reduced-motion desliga animate-pulse e transitions.
- [ ] aria-live anuncia 8 estados + qualidade reduzida.
- [ ] Foco visível no canvas (anel visível).
- [ ] Tab não é bloqueado no canvas.

## Fase 3
- [ ] Zero hex soltos em componentes (exceto tokens).
- [ ] docs/02 lista 11 tokens (ou código reduz a 8).
- [ ] Contraste WCAG AA em todos os textos.

## Fase 4
- [ ] docs/README.md existe e indexa os 7 .md.
- [ ] PROJECT.md com 16 FEATs.
- [ ] TEST_INFRA/TEST_READY unificados.
- [ ] .gitattributes com eol=lf.
- [ ] Cabeçalho padrão em todos os .md.

## Fase 5
- [ ] CI roda tsc + vitest + check-lines.
- [ ] gen/schemas fora do índice (ou gitignored).
- [ ] Push autorizado.
