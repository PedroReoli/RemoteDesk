import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { NativeSessionPanel } from '../components/NativeSessionPanel'
import { startNativeSession } from '../services/nativeSession'
const { listeners } = vi.hoisted(() => ({ listeners: new Map<string, (e: { payload: unknown }) => void>() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async (name, callback) => { listeners.set(name, callback); return () => listeners.delete(name) }) }))
afterEach(() => { vi.resetAllMocks(); listeners.clear(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ })
it('cannot start real IO in a browser', async () => {
  await expect(startNativeSession('r1', 1, 7)).rejects.toThrow('Windows')
  expect(invoke).not.toHaveBeenCalled()
})
it('binds frames and input to the current native generation and clears on end', async () => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  const status = { state: 'ready' as const, role: 'operator', requestId: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'CONTROL', host: 'localhost', port: 3002, received: 0, lastKind: '', message: '', generation: 9, cipherReady: true, live: true, viewOpen: true, remoteDisplay: 0 }
  vi.mocked(invoke).mockResolvedValue(undefined)
  const el = document.createElement('div'), root = createRoot(el)
  try {
    await act(async () => root.render(<NativeSessionPanel status={status} onUpdate={() => {}} />))
    const canvas = el.querySelector('canvas')!
    const frame = { display_id: 0, width: 2, height: 2, format: 'jpeg', data: 'AAAA'.repeat(40), timestamp: 123 }
    await act(async () => listeners.get('session:frame')!({ payload: { requestId: 'r1', generation: 8, frame: { ...frame, width: 99 } } }))
    expect(canvas.width).not.toBe(99)
    await act(async () => listeners.get('session:frame')!({ payload: { requestId: 'r1', generation: 9, frame } }))
    expect(canvas.width).toBe(2)
    const expand = Array.from(el.querySelectorAll('button')).find(b => b.textContent === 'Expandir visualização')!
    expect(expand).toBeDefined()
    await act(async () => expand.click())
    expect(Array.from(el.querySelectorAll('button')).some(b => b.textContent === 'Recolher visualização')).toBe(true)
    await act(async () => (el.querySelector('input[type="checkbox"]') as HTMLInputElement).click())
    expect(canvas.tabIndex).toBe(0)
    await act(async () => canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true })))
    expect(invoke).toHaveBeenCalledWith('send_session_input', expect.objectContaining({ requestId: 'r1', generation: 9, event: expect.objectContaining({ device: 'keyboard', kind: 'down', key: 'a' }) }))
    await act(async () => canvas.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    expect(invoke).toHaveBeenCalledWith('release_session_input', { requestId: 'r1', generation: 9 })
    const before = vi.mocked(invoke).mock.calls.filter(c => c[0] === 'send_session_input').length
    await act(async () => listeners.get('session:ended')!({ payload: { requestId: 'r1', generation: 9 } }))
    await act(async () => listeners.get('session:frame')!({ payload: { requestId: 'r1', generation: 9, frame: { ...frame, width: 88 } } }))
    expect(canvas.width).not.toBe(88)
    expect(el.querySelector('[data-viewer-state]')?.getAttribute('data-viewer-state')).toBe('ended')
    await act(async () => canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true })))
    expect(vi.mocked(invoke).mock.calls.filter(c => c[0] === 'send_session_input')).toHaveLength(before)
  } finally { await act(async () => root.unmount()) }
  expect(invoke).toHaveBeenCalledWith('close_native_session', { requestId: 'r1', generation: 9 })
})
