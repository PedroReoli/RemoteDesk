import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { listen, type EventCallback } from '@tauri-apps/api/event'
import { StartupBoundary } from '../components/StartupBoundary'
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }))
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ })
it('mounts no application controls until native protection is ready and then stops polling', async () => {
  vi.useFakeTimers(); (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(invoke).mockResolvedValueOnce('pending').mockResolvedValue('ready')
  const container = document.createElement('div'); const root = createRoot(container)
  try {
    await act(async () => root.render(<StartupBoundary><button>Atendimento</button></StartupBoundary>))
    expect(container.querySelector('button')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(container.textContent).toBe('Atendimento')
    const calls = vi.mocked(invoke).mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(invoke).toHaveBeenCalledTimes(calls)
  } finally { await act(async () => root.unmount()) }
})
it('keeps controls unavailable if initialization fails', async () => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(invoke).mockResolvedValue('blocked')
  const container = document.createElement('div'); const root = createRoot(container)
  try {
    await act(async () => root.render(<StartupBoundary><button>Atendimento</button></StartupBoundary>))
    expect(container.querySelector('button')).toBeNull()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('acesso está bloqueado')
  } finally { await act(async () => root.unmount()) }
})

it('checks native protection as soon as the readiness event comes in', async () => {
  vi.useFakeTimers()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  let onStatus: EventCallback<unknown> | undefined
  vi.mocked(listen).mockImplementation(async (_event, callback) => {
    onStatus = callback as EventCallback<unknown>
    return () => {}
  })
  vi.mocked(invoke).mockResolvedValueOnce('pending').mockResolvedValue('ready')
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(async () => root.render(<StartupBoundary><button>Atendimento</button></StartupBoundary>))
    expect(container.querySelector('button')).toBeNull()
    await act(async () => onStatus?.({ event: 'remotedesk-startup-status', id: 1, payload: undefined }))
    expect(container.querySelector('button')?.textContent).toBe('Atendimento')
  } finally { await act(async () => root.unmount()) }
})
