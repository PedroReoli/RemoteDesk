import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, useEffect } from 'react'
import { ComputerUsePanel } from '../components/computerUse/ComputerUsePanel'
import { AiActionPanel } from '../components/computerUse/AiActionPanel'
import { ActionHistory, SessionReplay } from '../components/computerUse/ActionHistory'
import { useMcpBridge } from '../hooks/useMcpBridge'

function BridgeHistoryProbe({ deviceId, secret }: { deviceId: string; secret?: string }) {
  const bridge = useMcpBridge(deviceId)
  useEffect(() => {
    if (secret) void bridge.dispatch('type', { text: secret })
  }, [bridge.dispatch, secret])
  return <output data-testid="bridge-history-json">{JSON.stringify(bridge.history)}</output>
}

function render(node: React.ReactNode) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => {
    root.render(node)
  })
  return { container, root }
}

function mockFetchOk(payload: unknown = { accepted: true, commandId: 'cmd-1', deviceId: 'DEV-01' }) {
  return vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve(payload) })
}

describe('computer-use E2E com MCP bridge', () => {
  let origFetch: typeof fetch
  beforeEach(() => {
    origFetch = globalThis.fetch
  })
  afterEach(() => {
    globalThis.fetch = origFetch
    vi.restoreAllMocks()
  })

  it('monta painel com viewport + AI panel + tabs (data-testid)', () => {
    globalThis.fetch = mockFetchOk({ deviceId: 'DEV-01', state: {}, updatedAt: new Date().toISOString() }) as never
    const { container, root } = render(<ComputerUsePanel deviceId="DEV-01" currentFrame={null} status="connected" />)
    expect(container.querySelector('[data-testid="computer-use-panel"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="computer-use-viewport"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="computer-use-ai-panel"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="computer-use-tab-control"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="computer-use-announcer"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="mcp-bridge-status"]')).not.toBeNull()
    act(() => root.unmount())
    container.remove()
  })

  it('troca para aba histórico com empty states acessíveis', () => {
    globalThis.fetch = mockFetchOk({ deviceId: 'DEV-01', state: {}, updatedAt: new Date().toISOString() }) as never
    const { container, root } = render(<ComputerUsePanel deviceId="DEV-01" currentFrame={null} status="connected" />)
    const tab = container.querySelector('[data-testid="computer-use-tab-history"]') as HTMLElement
    act(() => {
      tab.click()
    })
    expect(container.querySelector('[data-testid="computer-use-history"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="history-empty"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="replay-empty"]')).not.toBeNull()
    act(() => root.unmount())
    container.remove()
  })

  it('AiActionPanel: envia comando type via dispatch (E2E MCP)', async () => {
    const onDispatch = vi.fn().mockResolvedValue({ accepted: true, commandId: 'c1', deviceId: 'DEV-01' })
    const { container, root } = render(<AiActionPanel deviceId="DEV-01" onDispatch={onDispatch} status="ready" />)
    const input = container.querySelector('[data-testid="ai-type-input"]') as HTMLInputElement
    const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      input.focus()
      native.call(input, 'hello')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const form = input.closest('form') as HTMLFormElement
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(onDispatch).toHaveBeenCalledWith('type', { text: 'hello' })
    act(() => root.unmount())
    container.remove()
  })

  it('ActionHistory: lista estados sent/error com role status', () => {
    const { container, root } = render(
      <ActionHistory
        history={[
          { id: 'h1', command: 'click', status: 'sent', at: new Date().toISOString(), commandId: 'c1' },
          { id: 'h2', command: 'type', status: 'error', at: new Date().toISOString(), error: 'boom' },
        ]}
      />
    )
    expect(container.querySelector('[data-testid="history-count"]')?.textContent).toContain('2 ações')
    expect(container.querySelectorAll('[role="status"]').length).toBeGreaterThanOrEqual(2)
    act(() => root.unmount())
    container.remove()
  })

  it('não retém argumentos sensíveis e limpa o histórico ao trocar de dispositivo', async () => {
    const { container, root } = render(<BridgeHistoryProbe deviceId="DEV-01" secret="segredo-nao-reter" />)
    await act(async () => { await Promise.resolve() })
    const history = container.querySelector('[data-testid="bridge-history-json"]')
    expect(history?.textContent).toContain('type')
    expect(history?.textContent).not.toContain('segredo-nao-reter')
    expect(history?.textContent).not.toContain('text')

    await act(async () => {
      root.render(<BridgeHistoryProbe deviceId="DEV-02" />)
      await Promise.resolve()
    })
    expect(history?.textContent).toBe('[]')
    act(() => root.unmount())
    container.remove()
  })

  it('SessionReplay: empty + replay com data-testid por sessão', () => {
    const e1 = render(<SessionReplay sessions={[]} />)
    expect(e1.container.querySelector('[data-testid="replay-empty"]')).not.toBeNull()
    act(() => e1.root.unmount())
    e1.container.remove()
    const onReplay = vi.fn()
    const e2 = render(<SessionReplay sessions={[{ id: 's1', label: 'Sessão Caixa 01', at: 'hoje' }]} onReplay={onReplay} />)
    const btn = e2.container.querySelector('[data-testid="replay-s1"]') as HTMLElement
    act(() => {
      btn.click()
    })
    expect(onReplay).toHaveBeenCalledWith('s1')
    act(() => e2.root.unmount())
    e2.container.remove()
  })

  it('exibe alerta de erro do bridge (role=alert)', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500, text: () => Promise.resolve('boom') }) as never
    const { container, root } = render(<ComputerUsePanel deviceId="DEV-01" currentFrame={null} status="connected" />)
    const viewport = container.querySelector('[data-testid="computer-use-viewport"]') as HTMLElement
    await act(async () => {
      viewport.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 50))
    })
    expect(container.querySelector('[data-testid="computer-use-error"]')).not.toBeNull()
    act(() => root.unmount())
    container.remove()
  })
})
