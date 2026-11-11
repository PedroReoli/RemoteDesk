# Bloqueadores — Squad Frontend

## S1 (bloqueante)
- B1: Dois pipelines de frame; rAF zumbi a 60 Hz.
- B2: FPS sem lastro; "Baixa Latência" texto fixo sem medição.
- B3: Zero prefers-reduced-motion com 3 animações infinitas.
- B4: Sem métrica de frames perdidos/bytes/fila.

## S2 (alto)
- B5: isReducedQuality compara relógio host vs cliente.
- B6: Wheel remoto divide por 30 → trackpad não rola.
- B7: aria-live cobre 4 de 8 estados.
- B8: focus:outline-none + Tab bloqueado no canvas.
- B9: Sem cursor remoto e sem dirty rectangles.

## S3 (médio)
- B10: Monitor::all() a cada frame; base64 alocando String nova; 62.5 fps pedidos.
- Hex proibido (#0F273F) em RemoteCanvasViewer.tsx:17 e useRemoteViewer.ts:170/175.
- Tokens: doc lista 8, código usa 11.
- Captura: 435 MB/s de tráfego de memória (RGBA→RGB).
- Docs: 49% em inglês, sem índice, números divergentes (35 vs 43, 60 vs 94).
- README lista 6 opções do CLI, são 7.
- Referência cruzada errada para segredos (README → THIRD-PARTY, deveria ser docs/02).
- Sem CI, sem .gitattributes, gen/schemas commitado.
