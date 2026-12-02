import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import App from '../App'
import { RelayPanel } from '../components/RelayPanel'
import { configureApi, getBearerToken } from '../services/apiClient'
import { connectAgentMutualRelay, connectOperatorMutualRelay, closeRelay, closeRelayIfNative } from '../services/relay'
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => vi.fn()) }))
afterEach(() => {
  vi.useRealTimers(); vi.resetAllMocks(); vi.unstubAllGlobals()
  configureApi('http://localhost:3000', '', 'bearer')
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
})
it('passes only the independently obtained public pin to native mutual-handshake commands', async () => {
  await expect(connectAgentMutualRelay('r1',3002,'public-test')).rejects.toThrow('Windows')
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(invoke).mockResolvedValue({state:'handshaking'})
  await connectAgentMutualRelay('r1',3002,'public-test')
  expect(invoke).toHaveBeenCalledWith('connect_agent_mutual_relay',{requestId:'r1',port:3002,peerPublicKey:'public-test'})
  await connectOperatorMutualRelay('https://api.invalid','r1','example-token-only',3002,'public-test')
  expect(invoke).toHaveBeenCalledWith('connect_operator_mutual_relay',{apiUrl:'https://api.invalid',requestId:'r1',token:'example-token-only',port:3002,peerPublicKey:'public-test'})
})
it('requires native TLS and exposes only the mutual agent join', async () => {
  await expect(connectAgentMutualRelay('r1', 3002, 'public-test')).rejects.toThrow('Windows')
  expect(invoke).not.toHaveBeenCalled()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(invoke).mockResolvedValue({ state: 'closed' })
  await connectAgentMutualRelay('r1', 3002, 'public-test')
  expect(invoke).toHaveBeenCalledWith('connect_agent_mutual_relay', { requestId: 'r1', port: 3002, peerPublicKey: 'public-test' })
  await closeRelay()
  expect(invoke).toHaveBeenCalledWith('close_relay')
})
it('closes a native relay before credentials can be cleared and is a no-op in browser-only mode', async () => {
  await closeRelayIfNative()
  expect(invoke).not.toHaveBeenCalled()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(invoke).mockResolvedValue({ state: 'closing' })
  await closeRelayIfNative()
  expect(invoke).toHaveBeenCalledWith('close_relay')
})
it('keeps API access configured when native shutdown cannot be confirmed', async () => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ accessToken: 'test-only', expiresIn: 900 }) })
    .mockResolvedValueOnce({ ok: true, json: async () => [] }))
  const closed = { state: 'closed', role: '', requestId: '', deviceId: '', operatorId: '', scope: '', host: '', port: 0, received: 0, lastKind: '', message: 'Fechado' }
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'host_consent_status') return []
    if (command === 'relay_status') return closed
    if (command === 'close_relay') throw new Error('native close failed')
    return undefined
  })
  const element = document.createElement('div'); const root = createRoot(element)
  try {
    await act(async () => root.render(<App />))
    const email = element.querySelector('#api-email') as HTMLInputElement
    const password = element.querySelector('#api-password') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(email, 'operator@example.test')
      email.dispatchEvent(new Event('input', { bubbles: true }))
      password.value = 'password-test-only'
    })
    await act(async () => element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    const clear = Array.from(element.querySelectorAll('button')).find(button => button.textContent === 'Encerrar sessão e limpar acesso')
    expect(clear).toBeDefined()
    await act(async () => clear!.click())
    expect(vi.mocked(invoke).mock.calls.some(([command]) => command === 'close_relay')).toBe(true)
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('O acesso foi mantido')
    expect(Array.from(element.querySelectorAll('button')).some(button => button.textContent === 'Encerrar sessão e limpar acesso')).toBe(true)
  } finally { await act(async () => root.unmount()) }
})

it('removes an expired credential even when native shutdown cannot be confirmed', async () => {
  vi.useFakeTimers()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ accessToken: 'expired-test-only', expiresIn: 1 }) })
    .mockResolvedValueOnce({ ok: true, json: async () => [] }))
  const closed = { state: 'closed', role: '', requestId: '', deviceId: '', operatorId: '', scope: '', host: '', port: 0, received: 0, lastKind: '', message: 'Fechado' }
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'host_consent_status') return []
    if (command === 'relay_status') return closed
    if (command === 'close_relay') throw new Error('native close failed')
    return undefined
  })
  const element = document.createElement('div'); const root = createRoot(element)
  const fill = async (id: string, value: string) => {
    const input = element.querySelector(id) as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  try {
    await act(async () => root.render(<App />))
    await fill('#api-email', 'operator@example.test')
    await fill('#api-password', 'password-test-only')
    await act(async () => element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(getBearerToken()).toBe('expired-test-only')
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(getBearerToken()).toBe('')
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('expirou e foi removida')
    expect(element.querySelector('#api-password')).not.toBeNull()
  } finally { await act(async () => root.unmount()) }
})

it('blocks sends and reconnection after a status failure, preserves local close and recovers on confirmed status', async () => {
  vi.useFakeTimers()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  let unavailable = false
  const ready = { state: 'ready', role: 'agent', requestId: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', host: 'localhost', port: 3002, received: 0, lastKind: '', message: 'Somente sinalização', cipherReady: true, sentFrames: 12, droppedFrames: 3, sentBytes: 4096 }
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === 'relay_status' && unavailable) throw new Error('IPC indisponível')
    return ready
  })
  const element = document.createElement('div'); const root = createRoot(element)
  const button = (label: string) => Array.from(element.querySelectorAll('button')).find((b) => b.textContent === label)!
  try {
    await act(async () => root.render(<RelayPanel />))
    expect(element.textContent).toContain('Pronto')
    expect(element.textContent).toContain('Agente / host')
    expect(element.textContent).toContain('Somente visualização')
    expect(element.textContent).not.toContain('Estado: ready')
    expect(element.textContent).toContain('12 quadro(s) enviado(s) · 3 descartado(s) por backpressure · 4.0 KiB enfileirados')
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
it('uses the in-memory operator credential for IPC without rendering a token field', async () => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  configureApi('https://api.example.test', 'example-test-only', 'bearer')
  const element = document.createElement('div'); const root = createRoot(element)
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === 'connect_operator_mutual_relay') {
      expect(args).toMatchObject({ token: 'example-test-only' })
    }
    return { state: command === 'relay_status' ? 'closed' : 'ready', role: 'operator', requestId: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', host: 'localhost', port: 3002, received: 0, lastKind: '', message: 'Relay pronto apenas para sinalização; mídia/controle bloqueados.' }
  })
  try {
    await act(async () => root.render(<RelayPanel operatorRequestId="r1" />))
    await act(async () => { await Promise.resolve() })
    const peerKey = element.querySelector('input[aria-label="Chave pública remota"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(peerKey, 'p'.repeat(59))
      peerKey.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(element.querySelector('input[type="password"]')).toBeNull()
    await act(async () => element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(element.textContent).toContain('mídia/controle bloqueados')
    expect(element.textContent).not.toContain('example-test-only')
  } finally { await act(async () => root.unmount()) }
})

it('lets an authenticated operator revoke the request from the relay screen', async () => {
  configureApi('https://api.example.test', 'example-test-only', 'bearer')
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    id: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', status: 'REVOKED',
    expiresAt: '2026-11-14T10:00:00.000Z',
  }) })
  vi.stubGlobal('fetch', fetchMock)
  const element = document.createElement('div'); const root = createRoot(element)
  try {
    await act(async () => root.render(<RelayPanel operatorRequestId="r1" />))
    await act(async () => { await Promise.resolve() })
    const revoke = Array.from(element.querySelectorAll('button')).find(button => button.textContent === 'Revogar pedido na API')
    expect(revoke).toBeDefined()
    await act(async () => { revoke!.click(); await Promise.resolve() })
    for (const label of ['Continuar', 'Confirmar ação']) {
      const button = Array.from(element.querySelectorAll('button')).find(item => item.textContent === label)!
      await act(async () => button.click())
    }
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/api/v1/session-requests/mine/r1/revoke')
    expect(element.textContent).toContain('Pedido r1 revogado na API')
  } finally { await act(async () => root.unmount()) }
})

it('keeps an operator session mounted while navigating to another area', async () => {
  vi.useFakeTimers()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(listen).mockResolvedValue(vi.fn())
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === 'host_consent_status') return []
    if (command === 'relay_status') return {
      state: 'ready', role: 'operator', requestId: 'r1', deviceId: 'd1', operatorId: 'u1',
      scope: 'VIEW', host: 'localhost', port: 3002, received: 0, lastKind: '', message: 'Pronto',
      cipherReady: true, live: true, generation: 7, remoteDisplay: 1,
    }
    return undefined
  })
  const element = document.createElement('div'); const root = createRoot(element)
  const click = async (label: string) => {
    const button = Array.from(element.querySelectorAll('button')).find((candidate) => candidate.textContent === label)
    expect(button).toBeDefined()
    await act(async () => button!.click())
  }
  try {
    await act(async () => root.render(<App />))
    await click('Relay TLS')
    await act(async () => { await Promise.resolve() })
    expect(element.querySelector('#native-session-title')?.textContent).toBe('Tela remota')

    await click('Dispositivos')
    await act(async () => { await Promise.resolve() })

    expect(element.querySelector('[hidden]')?.textContent).toContain('Relay TLS e sessão experimental')
    expect(vi.mocked(invoke).mock.calls.some(([command]) => command === 'close_native_session')).toBe(false)
  } finally { await act(async () => root.unmount()) }
})
