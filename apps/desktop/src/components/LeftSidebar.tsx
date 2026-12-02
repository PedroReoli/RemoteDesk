import { History, Inbox, LifeBuoy, Link2, Plug, Settings, ShieldCheck, Users, type LucideIcon } from 'lucide-react'
import appIcon from '../../src-tauri/icons/128x128.png'
import { Button } from './ui/button'

export type ReceivePage = 'receive' | 'requests' | 'invitations'
export type NavPage = ReceivePage | 'provide' | 'connections' | 'history' | 'settings' | 'agents'

export interface LeftSidebarProps {
  provider: boolean
  page: NavPage
  version: string
  navigate: (page: NavPage) => void
  onStartTutorial: (trigger: HTMLElement | null) => void
  mcpPaired?: boolean
}

export function LeftSidebar({ provider, page, version, navigate, onStartTutorial, mcpPaired }: LeftSidebarProps) {
  const nav = (id: NavPage, Icon: LucideIcon) => {
    const hidden = !provider && (id === 'provide' || id === 'connections')
    if (hidden) return null
    return (
      <Button
        key={id}
        variant="ghost"
        aria-current={page === id ? 'page' : undefined}
        onClick={() => navigate(id)}
        title={NAV_HELP[id]}
        className="domus-sidebar__item min-h-11 justify-start gap-3 px-3 text-sm"
      >
        <Icon aria-hidden="true" />
        {LABELS[id]}
      </Button>
    )
  }
  return (
    <aside aria-label="Menu do RemoteDesk" className="domus-sidebar domus-sidebar--left domus-scroll min-w-0">
      <div className="domus-sidebar__menu">
        <div className="domus-sidebar__brand flex items-center gap-3 px-4 py-5">
          <img src={appIcon} alt="" width={40} height={40} className="size-10 shrink-0 rounded-lg" />
          <p className="text-sm font-bold leading-tight tracking-tight text-domus-ink">Domus RemoteDesk</p>
        </div>
        <nav id="primary-navigation" aria-label="Navegação principal" data-visual-nav="true" className="domus-scroll flex flex-col gap-1.5 p-3">
          <p className="px-3 pt-1 text-xs font-medium text-domus-muted">Neste computador</p>
          {nav('receive', LifeBuoy)}
          {nav('requests', Inbox)}
          {nav('invitations', Link2)}
          {provider && <>
            <p className="px-3 pt-3 text-xs font-medium text-domus-muted">Área do prestador</p>
            {nav('provide', ShieldCheck)}
            {nav('connections', Users)}
          </>}
          <p className="px-3 pt-3 text-xs font-medium text-domus-muted">Aplicativo</p>
          {nav('history', History)}
          {mcpPaired && nav('agents', Plug)}
          {nav('settings', Settings)}
          <Button
            id="tutorial-trigger"
            type="button"
            variant="ghost"
            title="Abre o guia e retoma o último passo visitado."
            className="domus-sidebar__item min-h-11 justify-start gap-3 px-3 text-sm"
            onClick={event => onStartTutorial(event.currentTarget)}
          >
            <LifeBuoy aria-hidden="true" />
            Modo tutorial
          </Button>
        </nav>
      </div>
      <div className="border-t border-domus-border/60 px-5 py-3">
        <p className="text-[11px] text-domus-muted">v{version} · Aprovação local obrigatória</p>
      </div>
    </aside>
  )
}

const LABELS: Record<NavPage, string> = {
  receive: 'Receber suporte',
  requests: 'Pedidos recebidos',
  invitations: 'Convites e acessos',
  provide: 'Prestar suporte',
  connections: 'Computadores autorizados',
  history: 'Histórico',
  settings: 'Configurações',
  agents: 'Agentes',
}

const NAV_HELP: Record<NavPage, string> = {
  receive: 'Gere um convite e revise quem pediu acesso a este computador.',
  requests: 'Revise novos pedidos ou conecte um atendimento aprovado.',
  invitations: 'Acompanhe os convites emitidos e revogue acessos deste computador.',
  provide: 'Entre como prestador e use um convite para solicitar acesso.',
  connections: 'Consulte e gerencie seus vínculos de suporte recorrente.',
  history: 'Consulte os eventos de autorização e conexão.',
  settings: 'Ajuste o modo de uso, o servidor e o pareamento MCP.',
  agents: 'Consulte ou encerre o pareamento MCP ativo.',
}
