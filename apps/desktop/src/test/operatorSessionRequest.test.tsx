import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { OperatorSessionRequest } from '../components/OperatorSessionRequest'
import { configureApi } from '../services/apiClient'

afterEach(() => {
  vi.useRealTimers()
  configureApi('http://localhost:3000', '', 'bearer')
  vi.unstubAllGlobals()
})

it('reuses the idempotency key while retrying the same device and scope', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce({ ok: false, status: 503 })
    .mockResolvedValueOnce({ ok: true, json: async () => ({
      id: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', status: 'PENDING',
      expiresAt: '2099-11-14T10:00:00.000Z',
    }) })
  vi.stubGlobal('fetch', fetchMock)
  configureApi('https://api.example.test', 'operator-test-only', 'bearer')
  const element = document.createElement('div')
  const root = createRoot(element)
  const submit = async () => {
    await act(async () => element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  }
  try {
    await act(async () => root.render(<OperatorSessionRequest
      device={{ id: 'd1', hostname: 'Host teste', osName: 'Windows', isOnline: true }}
      onContinue={vi.fn()}
    />))
    await submit()
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('mesma chave idempotente')
    await submit()
    const firstKey = fetchMock.mock.calls[0][1].headers['Idempotency-Key']
    expect(fetchMock.mock.calls[1][1].headers['Idempotency-Key']).toBe(firstKey)
    expect(element.textContent).toContain('r1')
    expect(element.textContent).toContain('Aguardando decisão')
  } finally {
    await act(async () => root.unmount())
  }
})

it('blocks relay until approval and lets the operator revoke an active request', async () => {
  const onContinue = vi.fn()
  const record = { id: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', expiresAt: '2099-11-14T10:00:00.000Z' }
  const fetchMock = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...record, status: 'PENDING' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...record, status: 'APPROVED' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...record, status: 'REVOKED' }) })
  vi.stubGlobal('fetch', fetchMock)
  configureApi('https://api.example.test', 'operator-test-only', 'bearer')
  const element = document.createElement('div')
  const root = createRoot(element)
  const click = async (label: string) => {
    const button = Array.from(element.querySelectorAll('button')).find(candidate => candidate.textContent === label)
    expect(button).toBeDefined()
    await act(async () => { button!.click(); await Promise.resolve() })
  }
  try {
    await act(async () => root.render(<OperatorSessionRequest
      device={{ id: 'd1', hostname: 'Host teste', osName: 'Windows', isOnline: true }}
      onContinue={onContinue}
    />))
    await act(async () => element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(element.textContent).toContain('Aguardando decisão')
    expect(element.textContent).not.toContain('Continuar para Relay TLS')
    await click('Atualizar decisão')
    expect(element.textContent).toContain('Aprovado')
    await click('Continuar para Relay TLS')
    expect(onContinue).toHaveBeenCalledWith('r1')
    await click('Revogar pedido')
    await click('Continuar')
    await click('Confirmar ação')
    expect(element.textContent).toContain('Revogado')
    expect(element.textContent).not.toContain('Continuar para Relay TLS')
    expect(fetchMock.mock.calls[2][0]).toBe('https://api.example.test/api/v1/session-requests/mine/r1/revoke')
  } finally {
    await act(async () => root.unmount())
  }
})

it('blocks an approved request when its API deadline passes locally', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-14T10:00:00.000Z'))
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    id: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', status: 'APPROVED',
    expiresAt: '2026-11-14T10:00:01.000Z',
  }) }))
  configureApi('https://api.example.test', 'operator-test-only', 'bearer')
  const onContinue = vi.fn()
  const element = document.createElement('div')
  const root = createRoot(element)
  try {
    await act(async () => root.render(<OperatorSessionRequest
      device={{ id: 'd1', hostname: 'Host teste', osName: 'Windows', isOnline: true }}
      onContinue={onContinue}
    />))
    await act(async () => element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(element.textContent).toContain('Aprovado')
    expect(element.textContent).toContain('Continuar para Relay TLS')
    await act(async () => { await vi.advanceTimersByTimeAsync(1001) })
    expect(element.textContent).toContain('Expirado')
    expect(element.textContent).toContain('prazo informado pela API venceu')
    expect(element.textContent).not.toContain('Continuar para Relay TLS')
    expect(onContinue).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
  }
})
