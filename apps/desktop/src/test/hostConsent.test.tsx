import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { HostConsent, HostConsentIndicator, useHostConsentStatus } from '../components/HostConsent'
import { reviewHostRequest, revokeHostRequest, reconcileHostRevocations, type HostEntry } from '../services/hostConsent'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ })
const pending: HostEntry = {
  request: { id: 'test-request', deviceId: 'test-device', operatorId: 'test-operator', scope: 'CONTROL', status: 'PENDING', expiresAt: 'test-only' },
  localStatus: 'PENDING', message: 'Aguardando revisão local',
}

it('refuses browser decisions and sends only the request ID to native review', async () => {
  await expect(reviewHostRequest('test-request')).rejects.toThrow('Windows')
  expect(invoke).not.toHaveBeenCalled()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(invoke).mockResolvedValue([])
  await reviewHostRequest('test-request')
  expect(invoke).toHaveBeenCalledWith('review_host_request', { requestId: 'test-request' })
  await revokeHostRequest('test-request')
  expect(invoke).toHaveBeenCalledWith('revoke_host_request', { requestId: 'test-request' })
  await reconcileHostRevocations()
  expect(invoke).toHaveBeenCalledWith('reconcile_host_revocations')
})

it('announces a storage failure without claiming a confirmed revocation', async () => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(invoke).mockRejectedValue(new Error('Falha ao gravar bloqueio persistente; reconexão negada.'))
  const element = document.createElement('div'); const root = createRoot(element)
  const update = vi.fn()
  try {
    await act(async () => root.render(<HostConsent entries={[pending]} onUpdate={update} />))
    const stop = Array.from(element.querySelectorAll('button')).find((b) => b.textContent === 'Encerrar e revogar pedido')!
    await act(async () => stop.click())
    for (const label of ['Continuar', 'Confirmar ação']) {
      const button = Array.from(element.querySelectorAll('button')).find(item => item.textContent === label)!
      await act(async () => button.click())
    }
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Falha ao gravar bloqueio persistente')
    expect(update).not.toHaveBeenCalled()
    expect(stop.disabled).toBe(false)
  } finally { await act(async () => root.unmount()) }
})

it('drops stale approval from the indicator when native status fails and reports pending sync on recovery', async () => {
  vi.useFakeTimers()
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  const approved: HostEntry = { ...pending, localStatus: 'APPROVED_TRANSPORT_BLOCKED' }
  const revoked: HostEntry = { ...pending, localStatus: 'LOCAL_REVOKED_SYNC_PENDING' }
  vi.mocked(invoke).mockResolvedValueOnce([approved]).mockRejectedValueOnce('Storage unavailable').mockResolvedValue([revoked])
  function Indicator() {
    const status = useHostConsentStatus()
    return <HostConsentIndicator entries={status.entries} unavailable={status.unavailable} />
  }
  const element = document.createElement('div'); const root = createRoot(element)
  try {
    await act(async () => root.render(<Indicator />))
    expect(element.textContent).toContain('1 aprovação')
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(element.textContent).toContain('Estado de consentimento local indisponível')
    expect(element.textContent).not.toContain('1 aprovação')
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(element.textContent).toContain('sem confirmação da API')
    expect(element.textContent).not.toContain('indisponível')
  } finally { await act(async () => root.unmount()) }
})

it('shows operator, action, pending sync and the blocked transport indicator', async () => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  const element = document.createElement('div')
  const root = createRoot(element)
  const revoked: HostEntry = { ...pending, localStatus: 'LOCAL_REVOKED_SYNC_PENDING', message: 'API não confirmou revogação' }
  const update = vi.fn()
  vi.mocked(invoke).mockResolvedValue([revoked])
  try {
    await act(async () => root.render(<HostConsent entries={[pending]} onUpdate={update} />))
    expect(element.textContent).toContain('test-operator')
    expect(element.textContent).toContain('Controle de mouse e teclado')
    expect(element.textContent).toContain('Aguardando revisão local')
    expect(element.textContent).not.toContain('PENDING')
    const stop = Array.from(element.querySelectorAll('button')).find((b) => b.textContent === 'Encerrar e revogar pedido')!
    await act(async () => stop.click())
    for (const label of ['Continuar', 'Confirmar ação']) {
      const button = Array.from(element.querySelectorAll('button')).find(item => item.textContent === label)!
      await act(async () => button.click())
    }
    expect(update).toHaveBeenCalledWith([revoked])
    await act(async () => root.render(<><HostConsent entries={[revoked]} onUpdate={update} /><HostConsentIndicator entries={[revoked]} unavailable={false} /></>))
    expect(element.textContent).toContain('sem confirmação da API')
    expect(element.textContent).toContain('Aprovar um pedido não inicia compartilhamento')
    const review = Array.from(element.querySelectorAll('button')).find((b) => b.textContent === 'Revisar na janela nativa')!
    expect(review.disabled).toBe(true)
  } finally { await act(async () => root.unmount()) }
})
