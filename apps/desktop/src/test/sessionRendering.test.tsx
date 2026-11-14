import { afterEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { RemoteCanvasViewer, type FrameData } from '../components/RemoteCanvasViewer'

afterEach(() => vi.restoreAllMocks())

it('discards late decodes on replacement, disconnect and unmount', () => {
  const images: { onload: (() => void) | null; naturalWidth: number; naturalHeight: number }[] = []
  class ImageFixture {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    naturalWidth = 16
    naturalHeight = 16
    src = ''
    constructor() { images.push(this) }
  }
  vi.stubGlobal('Image', ImageFixture)
  const draw = vi.fn(), clear = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw, clearRect: clear } as unknown as CanvasRenderingContext2D)
  const el = document.createElement('div'), root = createRoot(el)
  const frame: FrameData = { display_id: 0, width: 16, height: 16, format: 'jpeg', timestamp: 1, data: 'AAAA'.repeat(40) }
  try {
    act(() => root.render(<RemoteCanvasViewer status="connected" currentFrame={frame} />))
    const first = images[0].onload!
    act(() => root.render(<RemoteCanvasViewer status="connected" currentFrame={{ ...frame, timestamp: 2 }} />))
    act(() => first())
    expect(draw).not.toHaveBeenCalled()
    act(() => images[1].onload!())
    expect(draw).toHaveBeenCalledTimes(1)
    expect(el.querySelector('canvas')?.getAttribute('data-rendered-frames')).toBe('1')
    const late = images[1].onload!
    act(() => root.render(<RemoteCanvasViewer status="error" currentFrame={frame} />))
    act(() => late())
    expect(draw).toHaveBeenCalledTimes(1)
    expect(clear).toHaveBeenCalled()
  } finally { act(() => root.unmount()); vi.unstubAllGlobals() }
})

it('rejects excessive image dimensions before creating a decoder', () => {
  const image = vi.fn()
  vi.stubGlobal('Image', image)
  const el = document.createElement('div'), root = createRoot(el)
  try {
    act(() => root.render(<RemoteCanvasViewer status="connected" currentFrame={{ display_id: 0, width: 8192, height: 8192, format: 'jpeg', data: 'AAAA'.repeat(40), timestamp: 1 }} />))
    expect(image).not.toHaveBeenCalled()
    expect(el.querySelector('canvas')?.getAttribute('data-rendered-frames')).toBe('0')
  } finally { act(() => root.unmount()); vi.unstubAllGlobals() }
})
