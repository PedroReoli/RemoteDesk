/**
 * Wheel accumulator com normalização de deltaMode.
 * Baseado em MDN WheelEvent: deltaMode 0 = pixel (DOM_DELTA_PIXEL),
 * 1 = linha (DOM_DELTA_LINE), 2 = página (DOM_DELTA_PAGE).
 * @see https://developer.mozilla.org/en-US/docs/Web/API/WheelEvent/deltaMode
 */

export interface WheelDelta {
  deltaX: number
  deltaY: number
  deltaMode: number
}

/** Altura de linha assumida para DOM_DELTA_LINE (convenção ~16px). */
export const LINE_HEIGHT_PX = 16

/** Normaliza deltas de wheel para pixels, independente de deltaMode. */
export function normalizeWheelDelta(
  e: WheelDelta,
  viewportHeightPx = 800
): { deltaX: number; deltaY: number } {
  if (e.deltaMode === 1) {
    return { deltaX: e.deltaX * LINE_HEIGHT_PX, deltaY: e.deltaY * LINE_HEIGHT_PX }
  }
  if (e.deltaMode === 2) {
    return { deltaX: e.deltaX * viewportHeightPx, deltaY: e.deltaY * viewportHeightPx }
  }
  return { deltaX: e.deltaX, deltaY: e.deltaY }
}

export interface AccumulatedWheel {
  deltaX: number
  deltaY: number
  events: number
}

/**
 * Acumulador com flush por janela de tempo: coalesce eventos de wheel
 * de alta frequência (ex.: trackpads) num único dispatch por janela.
 */
export function createWheelAccumulator(
  flush: (acc: AccumulatedWheel) => void,
  windowMs = 100,
  now: () => number = () => Date.now()
) {
  let acc: AccumulatedWheel = { deltaX: 0, deltaY: 0, events: 0 }
  let lastFlush = now()

  return {
    push(deltaX: number, deltaY: number) {
      acc.deltaX += deltaX
      acc.deltaY += deltaY
      acc.events += 1
      if (now() - lastFlush >= windowMs) {
        this.flushNow()
      }
    },
    flushNow() {
      if (acc.events === 0) return
      const snapshot = { ...acc }
      acc = { deltaX: 0, deltaY: 0, events: 0 }
      lastFlush = now()
      flush(snapshot)
    },
    pending() {
      return { ...acc }
    },
  }
}

export type WheelAccumulator = ReturnType<typeof createWheelAccumulator>
