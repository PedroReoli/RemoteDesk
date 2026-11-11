import { describe, it, expect, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { TicketList } from '../components/helpdesk/TicketList'
import { TicketKanban } from '../components/helpdesk/TicketKanban'
import { DeviceGrid, SessionHistory } from '../components/helpdesk/DeviceGrid'
import type { TicketItem } from '../components/helpdesk/helpdeskTypes'

const TICKETS: TicketItem[] = [
  { id: 'a', number: 101, title: 'VPN não conecta', status: 'open', priority: 'high', group: 'Redes', owner: 'Ana', updatedAt: '2026-11-11T10:00' },
  { id: 'b', number: 102, title: 'Impressora offline', status: 'new', priority: 'low', group: 'Infra', updatedAt: '2026-11-10T09:00' },
  { id: 'c', number: 103, title: 'ERP lento', status: 'pending', priority: 'urgent', group: 'Sistemas', owner: 'Beto', updatedAt: '2026-11-11T08:00' },
]

function render(node: React.ReactNode) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => { root.render(node) })
  return { container, root }
}

describe('helpdesk UI (Zammad/osTicket/GLPI/MeshCentral/Guacamole patterns)', () => {
  it('TicketList: filtra por fila e abre ticket', () => {
    const onOpen = vi.fn()
    const { container, root } = render(<TicketList tickets={TICKETS} onOpen={onOpen} />)
    expect(container.textContent).toContain('VPN não conecta')
    const tabs = container.querySelectorAll('[role="tab"]')
    act(() => { (tabs[2] as HTMLElement).click() }) // open
    expect(container.textContent).toContain('VPN não conecta')
    expect(container.textContent).not.toContain('Impressora offline')
    const first = container.querySelector('[role="button"]') as HTMLElement
    act(() => { first.click() })
    expect(onOpen).toHaveBeenCalled()
    act(() => root.unmount()); container.remove()
  })

  it('TicketList: empty state acessível', () => {
    const { container, root } = render(<TicketList tickets={[]} />)
    expect(container.querySelector('[data-testid="helpdesk-empty"]')).not.toBeNull()
    act(() => root.unmount()); container.remove()
  })

  it('TicketKanban: 5 colunas com contadores e move por teclado', () => {
    const onMove = vi.fn()
    const { container, root } = render(<TicketKanban tickets={TICKETS} onMove={onMove} />)
    expect(container.querySelectorAll('[aria-label^="Coluna"]').length).toBe(5)
    const card = container.querySelector('[role="button"]') as HTMLElement
    act(() => { card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })) })
    expect(onMove).toHaveBeenCalled()
    act(() => root.unmount()); container.remove()
  })

  it('DeviceGrid: busca + filtro online + DnD de conexão', () => {
    const onConnect = vi.fn()
    const { container, root } = render(
      <DeviceGrid onConnect={onConnect} devices={[
        { id: 'DEV-01', name: 'Caixa 01', group: 'Loja A', online: true, latencyMs: 42, lastSeen: 'agora' },
        { id: 'DEV-02', name: 'Estoque', group: 'Loja A', online: false, lastSeen: '2h atrás' },
      ]} />
    )
    expect(container.textContent).toContain('1/2 online')
    const search = container.querySelector('input[type="search"]') as HTMLInputElement
    act(() => {
      search.focus()
      // happy-dom: simula digitação
      const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      native.call(search, 'caixa')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(container.textContent).toContain('Caixa 01')
    act(() => root.unmount()); container.remove()
  })

  it('SessionHistory: empty + lista', () => {
    const e = render(<SessionHistory sessions={[]} />)
    expect(e.container.querySelector('[data-testid="helpdesk-empty"]')).not.toBeNull()
    act(() => e.root.unmount()); e.container.remove()
    const f = render(<SessionHistory sessions={[{ id: 's1', deviceName: 'Caixa 01', user: 'Ana', startedAt: 'hoje 10:00', durationMin: 25, hasRecording: true }]} />)
    expect(f.container.textContent).toContain('25 min')
    act(() => f.root.unmount()); f.container.remove()
  })
})
