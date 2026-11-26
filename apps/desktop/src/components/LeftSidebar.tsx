import { History, LifeBuoy, Settings, ShieldCheck, Users, type LucideIcon } from 'lucide-react'
import { Button } from './ui/button'
import { cn } from '../lib/utils'

export type NavPage = 'receive' | 'provide' | 'connections' | 'history' | 'settings'

export interface LeftSidebarProps {
  provider: boolean
  page: NavPage
  version: string
  navigate: (page: NavPage) => void
  onStartTutorial: (trigger: HTMLElement | null) => void
  onNavigate?: (page: NavPage) => void
}

export function LeftSidebar({ provider, page, version, navigate, onStartTutorial, onNavigate }: LeftSidebarProps) {
  const nav = (id: NavPage, Icon: LucideIcon) => {
    const hidden = !provider && (id === 'provide' || id === 'connections')
    if (hidden) return null
    return (
      <Button
        key={id}
        variant="ghost"
        aria-current={page === id ? 'page' : undefined}
        onClick={() => { onNavigate?.(id); navigate(id) }}
        className={cn('domus-control domus-sidebar__item h-9 justify-start gap-2 px-3 text-xs font-medium', page === id && 'bg-domus-paper text-domus-accent')}
      >
        <Icon aria-hidden="true" />
        {LABELS[id]}
      </Button>
    )
  }
  return (
    <aside aria-label="Menu do RemoteDesk" className="domus-sidebar domus-scroll flex min-w-0 flex-col justify-between border-b md:sticky md:top-0 md:h-screen md:overflow-y-auto md:border-b-0 md:border-r">
      <div>
        <div className="domus-sidebar__brand px-4 py-3.5">
          <p className="text-sm font-bold tracking-tight text-domus-ink">Domus RemoteDesk</p>
          <p className="text-[11px] text-domus-muted">Console de Suporte Técnico</p>
        </div>
        <nav id="primary-navigation" aria-label="Navegação principal" data-visual-nav="true" className="domus-scroll flex flex-col gap-1 p-2.5">
          <p className="px-2.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-domus-muted">Atendimento</p>
          {nav('provide', ShieldCheck)}
          {nav('connections', Users)}
          <p className="px-2.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-domus-muted">Local</p>
          {nav('receive', LifeBuoy)}
          {nav('history', History)}
          {nav('settings', Settings)}
          <Button
            id="tutorial-mode-item"
            type="button"
            variant="ghost"
            className="domus-control domus-sidebar__item h-9 justify-start gap-2 px-3 text-xs font-medium"
            onClick={event => onStartTutorial(event.currentTarget)}
          >
            <LifeBuoy aria-hidden="true" />
            Modo tutorial
          </Button>
          {!provider && <p className="px-2.5 pt-2 text-[10px] text-domus-muted">Ative o modo prestador nas configurações para atender.</p>}
        </nav>
      </div>
      <div className="space-y-2 border-t border-domus-border px-4 py-3">
        <Button id="tutorial-trigger" type="button" variant="outline" size="sm" className="domus-control w-full" onClick={event => onStartTutorial(event.currentTarget)}>
          Abrir tutorial guiado
        </Button>
        <p className="text-[11px] text-domus-muted">v{version} · Aprovação local obrigatória</p>
      </div>
    </aside>
  )
}

const LABELS: Record<NavPage, string> = {
  receive: 'Receber suporte',
  provide: 'Prestar suporte',
  connections: 'Computadores autorizados',
  history: 'Histórico',
  settings: 'Configurações',
}
