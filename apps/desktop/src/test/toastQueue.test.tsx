import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useToasts } from '../hooks/useToasts'

it('keeps at most three visible, replaces pending operations and promotes remaining notifications', async () => {
  const root = createRoot(document.createElement('div'))
  let view: ReturnType<typeof useToasts> | undefined
  function Harness() {
    view = useToasts()
    return null
  }
  vi.useFakeTimers()
  try {
    await act(async () => root.render(<StrictMode><Harness /></StrictMode>))
    await act(async () => {
      view!.push({ kind: 'loading', message: 'Preparando', operationId: 'operation' })
      view!.push({ kind: 'error', message: 'Falhou' })
      view!.push({ kind: 'warning', message: 'Atenção' })
      view!.push({ kind: 'info', message: 'Informação' })
    })
    expect(view!.visible.map(item => item.kind)).toEqual(['info', 'warning', 'error'])
    expect(view!.grouped).toBe(1)

    await act(async () => view!.push({ kind: 'success', message: 'Concluído', operationId: 'operation' }))
    expect(view!.visible.map(item => item.kind)).toEqual(['success', 'info', 'warning'])
    expect(view!.grouped).toBe(1)
    await act(async () => view!.dismiss(view!.visible[1].id))
    expect(view!.visible.map(item => item.kind)).toEqual(['success', 'warning', 'error'])
    expect(view!.grouped).toBe(0)

    await act(async () => vi.advanceTimersByTimeAsync(4000))
    expect(view!.visible.map(item => item.kind)).toEqual(['warning', 'error'])
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    expect(view!.visible.map(item => item.kind)).toEqual(['error'])
  } finally {
    await act(async () => root.unmount())
    vi.useRealTimers()
  }
})
