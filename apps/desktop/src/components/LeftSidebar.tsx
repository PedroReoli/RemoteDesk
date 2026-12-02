import { History, LifeBuoy, MonitorUp, Plug, Settings, ShieldCheck, Users, type LucideIcon } from 'lucide-react'
import { Button } from './ui/button'

export type NavPage = 'receive' | 'provide' | 'connections' | 'history' | 'settings' | 'agents'

export interface LeftSidebarProps {
  provider: boolean
  page: NavPage
  version: string
  navigate: (page: NavPage) => void
  onStartTutorial: (trigger: HTMLElement | null) => void
  onNavigate?: (page: NavPage) => void
  mcpPaired?: boolean
}

export function LeftSidebar({ provider, page, version, navigate, onStartTutorial, onNavigate, mcpPaired }: LeftSidebarProps) {
  const nav = (id: NavPage, Icon: LucideIcon) => {
    const hidden = !provider && (id === 'provide' || id === 'connections')
    if (hidden) return null
    return (
      <Button
        key={id}
        variant="ghost"
        aria-current={page === id ? 'page' : undefined}
        onClick={() => { onNavigate?.(id); navigate(id) }}
        title={NAV_HELP[id]}
        className="domus-sidebar__item h-9 justify-start gap-2 px-3 text-xs font-medium"
      >
        <Icon aria-hidden="true" />
        {LABELS[id]}
      </Button>
    )
  }
  return (
    <aside aria-label="Menu do RemoteDesk" className="domus-sidebar domus-sidebar--left domus-scroll min-w-0">
      <div>
        <div className="domus-sidebar__brand flex items-center gap-2.5 px-3 py-3.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-domus-paper text-domus-cyan"><MonitorUp className="size-4" aria-hidden="true" /></span>
          <p className="text-sm font-bold leading-tight tracking-tight text-domus-ink">Domus RemoteDesk</p>
        </div>
        <nav id="primary-navigation" aria-label="Navegação principal" data-visual-nav="true" className="domus-scroll flex flex-col gap-1 p-2.5">
          {provider && <>
            <p className="px-2.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-domus-muted">Atendimento</p>
            {nav('provide', ShieldCheck)}
            {nav('connections', Users)}
            <p className="px-2.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-domus-muted">Local</p>
          </>}
          {nav('receive', LifeBuoy)}
          {nav('history', History)}
          {mcpPaired && nav('agents', Plug)}
          {nav('settings', Settings)}
          <Button
            id="tutorial-trigger"
            type="button"
            variant="ghost"
            title="Abre o guia e retoma o último passo visitado."
            className="domus-sidebar__item h-9 justify-start gap-2 px-3 text-xs font-medium"
            onClick={event => onStartTutorial(event.currentTarget)}
          >
            <LifeBuoy aria-hidden="true" />
            Modo tutorial
          </Button>
          {!provider && <p className="px-2.5 pt-2 text-[10px] text-domus-muted">Ative o modo prestador nas configurações para atender.</p>}
        </nav>
      </div>
      <div className="border-t border-domus-border/60 px-4 py-2">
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
  agents: 'Agentes',
}

const NAV_HELP: Record<NavPage, string> = {
  receive: 'Gere um convite e revise quem pediu acesso a este computador.',
  provide: 'Entre como prestador e use um convite para solicitar acesso.',
  connections: 'Consulte e gerencie seus vínculos de suporte recorrente.',
  history: 'Consulte os eventos de autorização e conexão.',
  settings: 'Ajuste o modo de uso, o servidor e o pareamento MCP.',
  agents: 'Consulte ou encerre o pareamento MCP ativo.',
}
