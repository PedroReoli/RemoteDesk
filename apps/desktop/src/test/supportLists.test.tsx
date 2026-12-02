import { act, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { SupportConnections } from '../components/SupportConnections'
import { SupportHistory } from '../components/SupportHistory'
import { hostCall, operatorCall, type OperatorSession, type SupportEvent, type TrustedConnection } from '../services/support'

vi.mock('../services/support', async importOriginal => ({
  ...await importOriginal<typeof import('../services/support')>(),
  hostCall: vi.fn(),
  operatorCall: vi.fn(),
}))
afterEach(() => vi.resetAllMocks())

const apiUrl = 'https://support.example.invalid'
const session: OperatorSession = { accessToken: 'fixture-only', expiresAt: 0, expiresIn: 900, userId: 'operator', name: 'Fixture', fingerprint: '' }
const date = '2026-11-26T10:15:00Z'

function mount() {
  const element = document.createElement('div')
  const root = createRoot(element)
  return {
    element,
    render: (node: ReactNode) => act(async () => root.render(node)),
    click: (label: string) => {
      const button = [...element.querySelectorAll('button')].find(item => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)
      if (!button) throw new Error(`Botão ausente: ${label}`)
      return act(async () => button.click())
    },
    cleanup: () => act(async () => root.unmount()),
  }
}

it('keeps computer history available when reading the operator request fails', async () => {
  const view = mount()
  let rejectRequest: (error: Error) => void = () => {}
  vi.mocked(operatorCall).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectRequest = reject }))
  vi.mocked(hostCall).mockResolvedValue({ deviceId: 'host', codes: [], events: [{ id: 'audit', action: 'support:enroll', createdAt: date }] })
  try {
    await view.render(<SupportHistory apiUrl={apiUrl} session={session} prepared requestId="request" />)
    expect(view.element.querySelector('[role="status"]')?.textContent).toContain('Consultando o histórico')
    expect(hostCall).toHaveBeenCalledWith(apiUrl, 'snapshot')
    await view.click('Este computador')
    expect(view.element.querySelector('ol')?.textContent).toContain('Computador preparado')
    await act(async () => rejectRequest(new Error('API indisponível')))
    expect(view.element.querySelector('[role="alert"]')).toBeNull()
    await view.click('Último pedido do prestador')
    expect(view.element.querySelector('[role="alert"]')?.textContent).toContain('Não foi possível consultar o histórico')
    expect(view.element.querySelector('ol')).toBeNull()
    const records: SupportEvent[] = [{ id: 'audit-request', action: 'session_request:create', createdAt: date }]
    vi.mocked(operatorCall).mockResolvedValue(records)
    await view.click('Atualizar histórico')
    expect(view.element.querySelector('ol')?.textContent).toContain('Pedido criado')
    expect(hostCall).toHaveBeenCalledTimes(1)
  } finally { await view.cleanup() }
})

it('reloads recurring authorizations after revocation and does not show stale actions on request failure', async () => {
  const view = mount()
  const computer: TrustedConnection = {
    id: 'connection', deviceId: 'host', hostname: 'Computador de teste', mode: 'RECURRING', scope: 'VIEW',
    expiresAt: null, consumedAt: date, revokedAt: null, operatorId: 'operator', operatorName: null,
  }
  vi.mocked(operatorCall).mockResolvedValueOnce([computer]).mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error('API indisponível')).mockResolvedValueOnce([])
  try {
    await view.render(<SupportConnections apiUrl={apiUrl} session={session} onResult={vi.fn()} hasActiveRequest={false} />)
    expect(view.element.querySelector('ul')?.textContent).toContain(computer.hostname)
    await view.click('Revogar vínculo de Computador de teste')
    await view.click('Continuar')
    await view.click('Confirmar ação')
    expect(operatorCall).toHaveBeenCalledWith(apiUrl, session.accessToken, 'forget', { id: computer.id })
    expect(view.element.querySelector('[role="status"]')?.textContent).toContain('Vínculo recorrente revogado')
    expect(view.element.querySelector('[role="alert"]')?.textContent).toContain('Não foi possível consultar as autorizações')
    expect(view.element.querySelector('ul')).toBeNull()
    await view.click('Atualizar autorizações')
    expect(view.element.textContent).toContain('Nenhum computador vinculado')
  } finally { await view.cleanup() }
})

it('discards authorizations returned for the previous account', async () => {
  const view = mount()
  let finishPrevious: (rows: TrustedConnection[]) => void = () => {}
  vi.mocked(operatorCall)
    .mockImplementationOnce(() => new Promise(resolve => { finishPrevious = resolve }))
    .mockResolvedValueOnce([])
  const render = (account: OperatorSession) => view.render(
    <StrictMode><SupportConnections apiUrl={apiUrl} session={account} onResult={vi.fn()} hasActiveRequest={false} /></StrictMode>,
  )
  try {
    await render(session)
    expect(operatorCall).toHaveBeenCalledTimes(1)
    await render({ ...session, accessToken: 'other-fixture-only', userId: 'other' })
    expect(view.element.textContent).toContain('Nenhum computador vinculado')
    await act(async () => finishPrevious([{
      id: 'old', deviceId: 'old-host', hostname: 'Vínculo da conta anterior', mode: 'RECURRING', scope: 'VIEW',
      expiresAt: null, consumedAt: date, revokedAt: null, operatorId: 'operator', operatorName: null,
    }]))
    expect(view.element.textContent).not.toContain('Vínculo da conta anterior')
    expect(view.element.querySelector('ul')).toBeNull()
  } finally { await view.cleanup() }
})
