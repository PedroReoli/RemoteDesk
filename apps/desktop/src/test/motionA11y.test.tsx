import { describe, it, expect, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { RemoteCanvasViewer } from '../components/RemoteCanvasViewer'
import {
  normalizeWheelDelta,
  createWheelAccumulator,
  LINE_HEIGHT_PX,
} from '../hooks/useWheelAccumulator'
import { summarizeFrameIntervals, createFpsHarness, percentile } from '../hooks/useFpsHarness'

function renderViewer(status: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'error' = 'connected', extra: { errorMessage?: string; onMouseEvent?: (e: { kind: string; xNorm: number; yNorm: number }) => void; enableIpcDispatch?: boolean } = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => {
    root.render(<RemoteCanvasViewer status={status} errorMessage={extra.errorMessage} onMouseEvent={extra.onMouseEvent} enableIpcDispatch={extra.enableIpcDispatch} />)
  })
  return { container, root }
}

describe('aria-live cobre os 6 ViewerStates', () => {
  const states = ['idle', 'connecting', 'connected', 'reconnecting', 'ended', 'error'] as const
  for (const status of states) {
    it(`anuncia estado "${status}"`, () => {
      const { container, root } = renderViewer(status, status === 'error' ? { errorMessage: 'boom' } : {})
      const announcer = container.querySelector('[data-testid="a11y-status-announcer"]')
      expect(announcer).not.toBeNull()
      expect(announcer?.getAttribute('aria-live')).toBe('polite')
      expect(announcer?.getAttribute('data-viewer-state')).toBe(status)
      expect(announcer?.textContent?.trim().length).toBeGreaterThan(0)
      act(() => root.unmount())
      container.remove()
    })
  }
})

describe('viewer keyboard navigation', () => {
  it('keeps Tab and Shift+Tab local instead of trapping or forwarding them', () => {
    const { container, root } = renderViewer('connected', { enableIpcDispatch: false, onMouseEvent: vi.fn() })
    const canvas = container.querySelector('canvas')!
    for (const shiftKey of [false, true]) {
      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })
      act(() => { canvas.dispatchEvent(event) })
      expect(event.defaultPrevented).toBe(false)
    }
    act(() => root.unmount())
    container.remove()
  })

  it('keeps a passive local preview out of the tab order', () => {
    const { container, root } = renderViewer('connected', { enableIpcDispatch: false })
    expect(container.querySelector('canvas')!.tabIndex).toBe(-1)
    act(() => root.unmount())
    container.remove()
  })
})

describe('wheel: normalização de deltaMode', () => {
  it('pixel (mode 0) passa direto', () => {
    expect(normalizeWheelDelta({ deltaX: 10, deltaY: -20, deltaMode: 0 })).toEqual({
      deltaX: 10,
      deltaY: -20,
    })
  })
  it('linha (mode 1) multiplica por LINE_HEIGHT_PX', () => {
    const out = normalizeWheelDelta({ deltaX: 0, deltaY: 3, deltaMode: 1 })
    expect(out.deltaY).toBe(3 * LINE_HEIGHT_PX)
  })
  it('página (mode 2) multiplica pela altura da viewport', () => {
    const out = normalizeWheelDelta({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 900)
    expect(out.deltaY).toBe(900)
  })
})

describe('wheel: acumulador com flush por janela', () => {
  it('coalesce deltas e dispara um dispatch', () => {
    let now = 1000
    const calls: Array<{ deltaX: number; deltaY: number; events: number }> = []
    const acc = createWheelAccumulator((a) => calls.push(a), 100, () => now)
    acc.push(10, 5)
    acc.push(10, 5)
    expect(calls).toHaveLength(0)
    now += 120
    acc.push(10, 5)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual({ deltaX: 30, deltaY: 15, events: 3 })
  })
  it('flushNow esvazia pendências', () => {
    const calls: unknown[] = []
    const acc = createWheelAccumulator((a) => calls.push(a), 10_000, () => 0)
    acc.push(1, 1)
    acc.flushNow()
    expect(calls).toHaveLength(1)
    acc.flushNow()
    expect(calls).toHaveLength(1)
  })
})

describe('wheel no canvas: dispatch normalizado + acumulado', () => {
  it('envia deltas em pixel após flush da janela', () => {
    const origNow = Date.now
    let now = 1_000_000
    Date.now = () => now
    try {
      const onMouseEvent = vi.fn()
      const { container, root } = renderViewer('connected', { onMouseEvent, enableIpcDispatch: false })
      const canvas = container.querySelector('canvas[data-testid="remote-canvas"]') as HTMLElement
      expect(canvas).not.toBeNull()
      const mkWheel = (deltaY: number) => {
        const w = new WheelEvent('wheel', { deltaX: 0, deltaY, deltaMode: 0, bubbles: true })
        Object.defineProperties(w, {
          clientX: { value: 10 },
          clientY: { value: 10 },
        })
        return w
      }
      act(() => {
        canvas.dispatchEvent(mkWheel(100))
      })
      expect(onMouseEvent).not.toHaveBeenCalled()
      now += 150 // ultrapassa a janela de 100ms do acumulador
      act(() => {
        canvas.dispatchEvent(mkWheel(0))
      })
      expect(onMouseEvent).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'scroll' })
      )
      act(() => root.unmount())
      container.remove()
    } finally {
      Date.now = origNow
    }
  })
})

describe('FPS harness: avg/p95/jank', () => {
  it('percentile ordena e escolhe p95', () => {
    expect(percentile([1, 2, 3, 4, 5], 95)).toBe(5)
    expect(percentile([], 95)).toBe(0)
  })
  it('resume intervalos 60fps sem jank', () => {
    const s = summarizeFrameIntervals(Array(60).fill(16.7))
    expect(s.frames).toBe(60)
    expect(s.avgFps).toBeCloseTo(1000 / 16.7, 1)
    expect(s.p95IntervalMs).toBeCloseTo(16.7, 1)
    expect(s.jankFrames).toBe(0)
    expect(s.jankRate).toBe(0)
  })
  it('conta jank acima de 2x o budget', () => {
    const s = summarizeFrameIntervals([16.7, 16.7, 50, 16.7])
    expect(s.jankFrames).toBe(1)
    expect(s.jankRate).toBe(0.25)
  })
  it('harness acumula via record() e expõe snapshot', () => {
    const h = createFpsHarness()
    h.record(0)
    h.record(16.7)
    h.record(33.4)
    const s = h.snapshot()
    expect(s.frames).toBe(2)
    expect(s.avgFps).toBeGreaterThan(0)
  })
})
