import { Cable, History, Info, Plug, Settings } from 'lucide-react'
import appIcon from '../../src-tauri/icons/128x128.png'
import { Button } from './ui/button'

export type ReceivePage = 'receive' | 'requests' | 'invitations'
export type NavPage = ReceivePage | 'provide' | 'connections' | 'history' | 'settings' | 'agents' | 'about'

export const APP_AREAS = [
  ['history', 'Histórico', History], ['agents', 'Agentes', Plug], ['settings', 'Configurações', Settings], ['about', 'Sobre', Info],
] as const

export function LeftSidebar({ active, version, onConnection, page, navigate }: {
  active: boolean
  version: string
  onConnection: () => void
  page: NavPage | 'advanced'
  navigate: (page: NavPage) => void
}) {
  return (
    <aside aria-label="Menu do RemoteDesk" className="domus-sidebar domus-sidebar--left">
      <div className="domus-sidebar__menu">
        <div className="domus-sidebar__brand" title="Domus RemoteDesk">
          <img src={appIcon} alt="Domus RemoteDesk" width={36} height={36} />
        </div>
        <nav id="primary-navigation" aria-label="Navegação principal" data-visual-nav="true">
          <Button id="connection-home" type="button" variant="ghost" aria-current={active ? 'page' : undefined} onClick={onConnection} className="domus-sidebar__item">
            <Cable aria-hidden="true" /> Conexão
          </Button>
          {APP_AREAS.map(([destination, label, Icon]) => (
            <Button id={`nav-${destination}`} key={destination} type="button" variant="ghost" aria-current={page === destination ? 'page' : undefined} onClick={() => navigate(destination)} className="domus-sidebar__item" title={label}>
              <Icon aria-hidden="true" /> {label}
            </Button>
          ))}
        </nav>
      </div>
      <span className="domus-sidebar__version">v{version}</span>
    </aside>
  )
}
