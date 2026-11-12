# FPS real — harness do RemoteDesk (frontend)

O viewer mede **frames reais recebidos** via `createFpsHarness()` em
`apps/desktop/src/hooks/useFpsHarness.ts`:

- `record(nowMs)` é chamado a cada `currentFrame` renderizado no
  `RemoteCanvasViewer`, usando `performance.now()`.
- Métricas: **avg fps**, **intervalo médio (ms)**, **p95 do intervalo (ms)**,
  **jank** (frames com intervalo > 2× 16.7ms) e **jank rate**.
- O monitor (`data-testid="fps-monitor"`) atualiza a cada 30 frames para
  não re-renderizar por frame, expondo os valores em
  `data-avg-fps`, `data-p95-ms` e `data-jank-rate`.

## Medir no runtime real (não coberto por teste unitário)

Pré-requisitos (bloqueios de runtime reais):

1. App Tauri rodando (`pnpm --filter @remotedesk/desktop tauri dev`)
   com GPU/streaming disponíveis.
2. Sessão ativa com `currentFrame` chegando do agente remoto
   (stream de captura real, não frame simulado).
3. Sessão de ~60s em uso típico (cliques, scroll, digitação).

Leitura: inspecionar o elemento `fps-monitor` no DevTools do webview
ou instrumentar via `data-*` para telemetria.

## Por que não há número real neste diff

Vitest/happy-dom não possui GPU, `requestAnimationFrame` real nem stream
Tauri; os testes (`motionA11y.test.tsx`) validam apenas a matemática do
harness (avg/p95/jank) com intervalos sintéticos. Qualquer número de FPS
citado sem o runtime acima seria inventado.
