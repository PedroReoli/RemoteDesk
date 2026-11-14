import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { RelayPanel } from '../components/RelayPanel'
import { connectAgentRelay, connectAgentMutualRelay, connectOperatorMutualRelay, closeRelay } from '../services/relay'
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ })
it('passes only the independently obtained public pin to native mutual-handshake commands', async () => {
  await expect(connectAgentMutualRelay('r1',3002,'public-test')).rejects.toThrow('Windows')
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(invoke).mockResolvedValue({state:'handshaking'})
  await connectAgentMutualRelay('r1',3002,'public-test')
  expect(invoke).toHaveBeenCalledWith('connect_agent_mutual_relay',{requestId:'r1',port:3002,peerPublicKey:'public-test'})
  await connectOperatorMutualRelay('https://api.invalid','r1','example-token-only',3002,'public-test')
  expect(invoke).toHaveBeenCalledWith('connect_operator_mutual_relay',{apiUrl:'https://api.invalid',requestId:'r1',token:'example-token-only',port:3002,peerPublicKey:'public-test'})
})
it('requires native TLS and gives no renderer-supplied role/token for the agent join', async () => {
  await expect(connectAgentRelay('r1', 3002)).rejects.toThrow('Windows')
  expect(invoke).not.toHaveBeenCalled()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(invoke).mockResolvedValue({ state: 'closed' })
  await connectAgentRelay('r1', 3002)
  expect(invoke).toHaveBeenCalledWith('connect_agent_relay', { requestId: 'r1', port: 3002 })
  await closeRelay()
  expect(invoke).toHaveBeenCalledWith('close_relay')
})

it('blocks sends and reconnection after a status failure, preserves local close and recovers on confirmed status', async () => {
  vi.useFakeTimers()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  let unavailable = false
  const ready = { state: 'ready', role: 'agent', requestId: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', host: 'localhost', port: 3002, received: 0, lastKind: '', message: 'Somente sinalização', cipherReady: true }
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === 'relay_status' && unavailable) throw new Error('IPC indisponível')
    return ready
  })
  const element = document.createElement('div'); const root = createRoot(element)
  const button = (label: string) => Array.from(element.querySelectorAll('button')).find((b) => b.textContent === label)!
  try {
    await act(async () => root.render(<RelayPanel />))
    const input = element.querySelector('input[maxlength="8192"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'test-only')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(button('Enviar sinal diagnóstico').disabled).toBe(false)
    unavailable = true
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Envio e reconexão bloqueados')
    expect(element.textContent).toContain('Último estado conhecido, sem confirmação atual')
    expect(button('Enviar sinal diagnóstico').disabled).toBe(true)
    expect(button('Conectar sinalização').disabled).toBe(true)
    expect(button('Fechar canal local').disabled).toBe(false)
    await act(async () => {
      element.querySelectorAll('form')[1].dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(vi.mocked(invoke).mock.calls.some(([command]) => command === 'send_relay_signal')).toBe(false)
    unavailable = false
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(element.querySelector('[role="alert"]')).toBeNull()
    expect(button('Enviar sinal diagnóstico').disabled).toBe(false)
  } finally { await act(async () => root.unmount()) }
})
it('clears the operator token before IPC and labels ready as signaling only', async () => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  const element = document.createElement('div'); const root = createRoot(element)
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === 'connect_operator_mutual_relay') {
      expect(element.querySelector('input[type="password"]') && (element.querySelector('input[type="password"]') as HTMLInputElement).value).toBe('')
      expect(args).toMatchObject({ token: 'example-test-only' })
    }
    return { state: command === 'relay_status' ? 'closed' : 'ready', role: 'operator', requestId: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', host: 'localhost', port: 3002, received: 0, lastKind: '', message: 'Relay pronto apenas para sinalização; mídia/controle bloqueados.' }
  })
  try {
    await act(async () => root.render(<RelayPanel />))
    const select = element.querySelector('select') as HTMLSelectElement
    await act(async () => { select.value = 'operator'; select.dispatchEvent(new Event('change', { bubbles: true })) })
    ;(element.querySelector('input[type="password"]') as HTMLInputElement).value = 'example-test-only'
    await act(async () => element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(element.textContent).toContain('mídia/controle bloqueados')
    expect(element.textContent).not.toContain('example-test-only')
  } finally { await act(async () => root.unmount()) }
})
