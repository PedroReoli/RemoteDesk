import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import {
  RemoteCanvasViewer,
  type FrameData,
} from '../components/RemoteCanvasViewer'


describe('RemoteCanvasViewer Component (Tier 1: Feature Coverage)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('[T1.1] renders the root region with accessible label and Domus background (bg-domus-bg)', () => {
    act(() => {
      root.render(<RemoteCanvasViewer status="connected" />)
    })

    const region = container.querySelector('[role="region"]')
    expect(region).not.toBeNull()
    expect(region?.getAttribute('aria-label')).toBe('Transmissão Remota de Tela')
    expect(region?.className).toContain('bg-domus-bg')
  })

  it('[T1.2] renders HTML5 Canvas element with crosshair cursor', () => {
    act(() => {
      root.render(<RemoteCanvasViewer status="connected" />)
    })

    const canvas = container.querySelector('canvas[data-testid="remote-canvas"]')
    expect(canvas).not.toBeNull()
    expect(canvas?.className).toContain('cursor-crosshair')
  })

  it('[T1.3] updates canvas buffer dimensions when frame arrives', () => {
    const frame: FrameData = {
      display_id: 1,
      width: 1920,
      height: 1080,
      format: 'jpeg',
      data: 'AAAA', // Structurally valid placeholder; no decoded image in this test.
      timestamp: Date.now(),
    }

    act(() => {
      root.render(<RemoteCanvasViewer status="connected" currentFrame={frame} />)
    })

    const canvas = container.querySelector('canvas') as HTMLCanvasElement
    expect(canvas.width).toBe(1920)
    expect(canvas.height).toBe(1080)
    expect(canvas.getAttribute('data-rendered-frames')).toBe('0')
  })
})

describe('RemoteCanvasViewer Status & Accessibility (Tier 2: Boundary & Corner Cases)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('[T2.1] displays "Reconectando..." banner when session status is reconnecting', () => {
    act(() => {
      root.render(<RemoteCanvasViewer status="reconnecting" />)
    })

    const reconnectingBanner = container.querySelector('[data-testid="status-reconnecting"]')
    expect(reconnectingBanner).not.toBeNull()
    expect(reconnectingBanner?.textContent).toContain('Reconectando...')

    // A11y announcer
    const announcer = container.querySelector('[data-testid="a11y-status-announcer"]')
    expect(announcer?.textContent).toContain('Reconectando ao agente remoto...')
  })

  it('[T2.2] displays "Qualidade Reduzida" banner during packet loss under connected state', () => {
    act(() => {
      root.render(<RemoteCanvasViewer status="connected" isReducedQuality={true} />)
    })

    const reducedBanner = container.querySelector('[data-testid="status-reduced-quality"]')
    expect(reducedBanner).not.toBeNull()
    expect(reducedBanner?.textContent).toContain('Qualidade Reduzida')
  })

  it('[T2.3] does not display "Qualidade Reduzida" when stream quality is nominal', () => {
    act(() => {
      root.render(<RemoteCanvasViewer status="connected" isReducedQuality={false} />)
    })

    const reducedBanner = container.querySelector('[data-testid="status-reduced-quality"]')
    expect(reducedBanner).toBeNull()
  })

  it('[T2.4] renders error overlay when session transitions to error state', () => {
    const errorMsg = 'DXGI_ERROR_ACCESS_LOST: Sessão gráfica bloqueada pelo Windows'
    act(() => {
      root.render(<RemoteCanvasViewer status="error" errorMessage={errorMsg} />)
    })

    const errorOverlay = container.querySelector('[data-testid="status-error"]')
    expect(errorOverlay).not.toBeNull()
    expect(errorOverlay?.textContent).toContain(errorMsg)
  })

  it('[T2.5] ensures aria-live polite region is always present for screen reader accessibility', () => {
    act(() => {
      root.render(<RemoteCanvasViewer status="idle" />)
    })

    const announcer = container.querySelector('[aria-live="polite"]')
    expect(announcer).not.toBeNull()
    expect(announcer?.getAttribute('role')).toBe('status')
  })
})

describe('RemoteCanvasViewer Interactive Input Forwarding (Tier 3: Cross-Feature Combinations)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('[T3.1] dispatches normalized mouse click coordinates to operator input handler', () => {
    const onMouseEvent = vi.fn()

    act(() => {
      root.render(<RemoteCanvasViewer status="connected" onMouseEvent={onMouseEvent} />)
    })

    const canvas = container.querySelector('canvas') as HTMLCanvasElement

    // Mock getBoundingClientRect
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 50,
      width: 800,
      height: 450,
      right: 900,
      bottom: 500,
      x: 100,
      y: 50,
      toJSON: () => {},
    })

    // Click at center (x = 500, y = 275) -> relative: (400, 225) -> norm: (0.5, 0.5)
    act(() => {
      canvas.dispatchEvent(
        new MouseEvent('click', {
          clientX: 500,
          clientY: 275,
          bubbles: true,
        })
      )
    })

    expect(onMouseEvent).toHaveBeenCalledTimes(1)
    expect(onMouseEvent).toHaveBeenCalledWith({
      kind: 'click',
      xNorm: 0.5,
      yNorm: 0.5,
    })
  })
})
