import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { SupportWorkspace } from '../components/SupportWorkspace'
import { closeRelay, relayStatus, type RelayStatus } from '../services/relay'

vi.mock('../services/relay', () => ({ relayStatus: vi.fn(), closeRelay: vi.fn() }))
vi.mock('../components/NativeSessionPanel', () => ({
  NativeSessionPanel: ({ onStop }: { onStop: () => void }) => <div data-testid="session-panel"><button id="session-stop" onClick={onStop}>Encerrar sessão</button></div>,
}))

it('keeps the request reference and diagnostics available when relay status fails', async () => {
  const requestId = '9c4fd259-a10a-44e4-8ce7-1c54cac1f54d'
  const initial: RelayStatus = {
    state: 'connecting', generation: 1, role: 'operator', requestId, deviceId: '', operatorId: '',
    scope: 'VIEW', host: '', port: 0, received: 0, lastKind: '', message: '',
  }
  vi.mocked(relayStatus).mockRejectedValue(new Error('synthetic outage'))
  vi.mocked(closeRelay).mockResolvedValue({ ...initial, state: 'closed' })
  const rootElement = document.createElement('div')
  const root = createRoot(rootElement)
  const copy = vi.fn()
  try {
    await act(async () => root.render(<SupportWorkspace initial={initial} onCipherChange={vi.fn()} onCopyDiagnostics={copy} />))
    expect(rootElement.querySelector('[role="alert"]')?.textContent).toContain('Estado atual não confirmado')
    const button = [...rootElement.querySelectorAll('button')].find(item => item.textContent === 'Copiar diagnóstico')
    expect(button).toBeDefined()
    button?.click()
    expect(copy).toHaveBeenCalledWith(requestId)
  } finally {
    await act(async () => root.unmount())
    vi.resetAllMocks()
  }
})

it('withdraws cipher status and session controls when stopping, even with a delayed ready observation', async () => {
  const ready: RelayStatus = {
    state: 'ready', cipherReady: true, live: true, generation: 1,
    role: 'operator', requestId: 'fixture-request', deviceId: '', operatorId: '', scope: 'VIEW',
    host: '', port: 0, received: 0, lastKind: '', message: '',
  }
  let resolvePoll: ((value: RelayStatus) => void) | undefined
  vi.mocked(relayStatus).mockImplementationOnce(() => new Promise(resolve => { resolvePoll = resolve }))
  vi.mocked(closeRelay).mockResolvedValueOnce({ ...ready, state: 'closing', cipherReady: false, live: false })
  const element = document.createElement('div')
  const root = createRoot(element)
  const onCipherChange = vi.fn()
  try {
    await act(async () => root.render(<SupportWorkspace initial={ready} onCipherChange={onCipherChange} />))
    expect(onCipherChange).toHaveBeenLastCalledWith(true)
    expect(element.querySelector('[data-testid="session-panel"]')).not.toBeNull()
    await act(async () => element.querySelector<HTMLButtonElement>('#session-stop')?.click())
    expect(onCipherChange).toHaveBeenLastCalledWith(null)
    await act(async () => resolvePoll?.(ready))
    expect(element.querySelector('[data-testid="session-panel"]')).toBeNull()
    expect(element.querySelector('#tutorial-session')?.textContent).toBe('Encerrando atendimento')
  } finally {
    await act(async () => root.unmount())
    vi.resetAllMocks()
  }
})
