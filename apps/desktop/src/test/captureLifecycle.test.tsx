import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useRemoteViewer } from '../hooks/useRemoteViewer'
import * as ipc from '../services/tauriIpc'

vi.mock('../services/tauriIpc', () => ({
  onFrame: vi.fn(), onStatus: vi.fn(), onError: vi.fn(),
  startCapture: vi.fn(), stopCapture: vi.fn(),
}))

let viewer: ReturnType<typeof useRemoteViewer>
function Harness({ onStatusChange }: { onStatusChange: () => void }) {
  viewer = useRemoteViewer({ onStatusChange })
  return null
}
beforeEach(() => {
  vi.mocked(ipc.onFrame).mockResolvedValue(vi.fn())
  vi.mocked(ipc.onStatus).mockResolvedValue(vi.fn())
  vi.mocked(ipc.onError).mockResolvedValue(vi.fn())
  vi.mocked(ipc.startCapture).mockResolvedValue()
  vi.mocked(ipc.stopCapture).mockResolvedValue()
})
afterEach(() => vi.resetAllMocks())

it('preserves listeners across callback rerenders and stops capture on unmount', async () => {
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<Harness onStatusChange={() => {}} />))
  await act(async () => viewer.start())
  await act(async () => root.render(<Harness onStatusChange={() => {}} />))
  expect(ipc.onFrame).toHaveBeenCalledTimes(1)
  expect(ipc.stopCapture).not.toHaveBeenCalled()
  await act(async () => root.unmount())
  expect(ipc.stopCapture).toHaveBeenCalledTimes(1)
})

it('releases a listener that resolves after unmount', async () => {
  let resolve!: (fn: () => void) => void
  vi.mocked(ipc.onFrame).mockReturnValue(new Promise((done) => { resolve = done }))
  const release = vi.fn()
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(<Harness onStatusChange={() => {}} />))
  await act(async () => root.unmount())
  await act(async () => resolve(release))
  expect(release).toHaveBeenCalledTimes(1)
  expect(ipc.onStatus).not.toHaveBeenCalled()
})

it('does not poll animation frames when no canvas consumes the optional renderer', async () => {
  const raf = vi.spyOn(window, 'requestAnimationFrame')
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<Harness onStatusChange={() => {}} />))
    await act(async () => viewer.start())
    expect(raf).not.toHaveBeenCalled()
    expect(ipc.onFrame).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    raf.mockRestore()
  }
})

it('stops a capture whose start completes after unmount', async () => {
  let resolve!: () => void
  vi.mocked(ipc.startCapture).mockReturnValue(new Promise((done) => { resolve = done }))
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(<Harness onStatusChange={() => {}} />))
  let starting!: Promise<void>
  await act(async () => { starting = viewer.start() })
  await act(async () => root.unmount())
  await act(async () => { resolve(); await starting })
  expect(ipc.stopCapture).toHaveBeenCalledTimes(2)
})
