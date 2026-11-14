import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import App from '../App'
import { configureApi } from '../services/apiClient'
import { startCapture } from '../services/tauriIpc'

afterEach(() => {
  vi.unstubAllGlobals()
  configureApi('http://localhost:3000', '', 'bearer')
})

it('loads catalog, opens audit, clears access and blocks browser capture', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => [
    { id: '123456789', hostname: 'Estação teste', osName: 'Windows', isOnline: true },
  ] }).mockResolvedValueOnce({ ok: true, json: async () => [
    { id: 'e1', actor: 'operator1', action: 'session_request:revoked', createdAt: '2026-01-02' },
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
    await fill('#api-secret', 'test-only')
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(container.textContent).toContain('Estação teste')
    expect((container.querySelector('#api-secret') as HTMLInputElement).value).toBe('')
    await click('Auditoria')
    await fill('#request-id', 's1')
    await act(async () => container.querySelector('#request-id')!.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(container.textContent).toContain('session_request:revoked')
    await click('Limpar acesso')
    expect(container.textContent).not.toContain('session_request:revoked')
    await click('Captura local')
    const start = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Iniciar captura local')!
    expect(start.disabled).toBe(true)
    await expect(startCapture()).rejects.toThrow('Tauri')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
