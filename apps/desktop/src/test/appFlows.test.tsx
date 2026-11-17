import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import App from '../App'
import { configureApi, getBearerToken } from '../services/apiClient'
import { startCapture } from '../services/tauriIpc'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  configureApi('http://localhost:3000', '', 'bearer')
})

it('removes an expired operator credential and returns to login', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ accessToken: 'short-lived-test-only', expiresIn: 1 }) })
    .mockResolvedValueOnce({ ok: true, json: async () => [] }))
  const container = document.createElement('div')
  const root = createRoot(container)
  const fill = async (id: string, value: string) => {
    const input = container.querySelector(id) as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  try {
    await act(async () => root.render(<App />))
    await fill('#api-email', 'operator@example.test')
    await fill('#api-password', 'password-test-only')
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(getBearerToken()).toBe('short-lived-test-only')
    expect(container.textContent).toContain('a sessão e qualquer canal local serão encerrados')
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(getBearerToken()).toBe('')
    expect(container.querySelector('#api-password')).not.toBeNull()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('credencial do operador expirou')
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

it('logs in, creates a session request, prepares relay, opens audit, clears access and blocks browser capture', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ accessToken: 'operator-jwt-test-only', expiresIn: 900 }) })
    .mockResolvedValueOnce({ ok: true, json: async () => [
    { id: '123456789', hostname: 'Estação teste', osName: 'Windows', isOnline: true },
  ] }).mockResolvedValueOnce({ ok: true, json: async () => ({
    id: 'request-1', deviceId: '123456789', operatorId: 'operator1', scope: 'VIEW', status: 'PENDING', expiresAt: '2099-11-14T10:00:00.000Z',
  }) }).mockResolvedValueOnce({ ok: true, json: async () => ({
    id: 'request-1', deviceId: '123456789', operatorId: 'operator1', scope: 'VIEW', status: 'APPROVED', expiresAt: '2099-11-14T10:00:00.000Z',
  }) }).mockResolvedValueOnce({ ok: true, json: async () => [
    { id: 'e1', actor: 'operator1', action: 'session_request:revoked', createdAt: '2026-01-02' },
    { id: 'e2', actor: 'operator1', action: 'transport:closed', reason: 'authorization_lost', createdAt: '2026-01-02' },
  ] })
  vi.stubGlobal('fetch', fetchMock)
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const click = async (label: string) => {
    const button = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label)!
    expect(button).toBeDefined()
    await act(async () => button.click())
  }
  const fill = async (id: string, value: string) => {
    const input = container.querySelector(id) as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  try {
    await act(async () => root.render(<App />))
    expect(container.textContent).not.toContain('849 201 394')
    expect(container.querySelector('nav')?.textContent).not.toContain('Design System')
    expect(container.querySelector('#design-system-title')).toBeNull()
    expect(container.textContent).toContain('Vou prestar suporte')
    expect(container.textContent).toContain('Vou receber suporte')
    await click('Preparar este computador')
    expect(container.querySelector('h1')?.textContent).toBe('Pareamento')
    expect(document.activeElement).toBe(container.querySelector('h1'))
    await click('Dispositivos')
    await fill('#api-email', 'operator@example.test')
    await fill('#api-password', 'password-test-only')
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(container.textContent).toContain('Estação teste')
    expect(container.querySelector('#api-password')).toBeNull()
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ email: 'operator@example.test', password: 'password-test-only' })
    await click('Solicitar sessão')
    await click('Solicitar consentimento')
    expect(container.textContent).toContain('request-1')
    expect(container.textContent).toContain('Aguardando decisão')
    expect(fetchMock.mock.calls[2][1].headers['Idempotency-Key']).toBeTruthy()
    expect(container.textContent).not.toContain('Continuar para Relay TLS')
    await click('Atualizar decisão')
    expect(container.textContent).toContain('Aprovado')
    await click('Continuar para Relay TLS')
    expect(container.textContent).toContain('Abra o aplicativo Windows para conectar o relay nativo')
    expect((container.querySelector('input[aria-label="ID do pedido aprovado"]') as HTMLInputElement).value).toBe('request-1')
    await click('Auditoria')
    expect(document.activeElement).toBe(container.querySelector('h1'))
    await act(async () => container.querySelector('#request-id')!.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(container.textContent).toContain('session_request:revoked')
    expect(container.textContent).toContain('autorização, concessão ou validade perdida')
    await click('Encerrar sessão e limpar acesso')
    expect(container.textContent).not.toContain('session_request:revoked')
    await click('Captura local')
    const start = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Iniciar captura local')!
    expect(start.disabled).toBe(true)
    await expect(startCapture()).rejects.toThrow('Tauri')
    expect(fetchMock).toHaveBeenCalledTimes(5)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
