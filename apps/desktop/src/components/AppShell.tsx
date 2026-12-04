import { ConfirmAction } from './ui/confirm-action'
import { useEffect, useRef, type ReactNode } from 'react'
import { CircleHelp, Maximize2, Minimize2, PanelRight } from 'lucide-react'
import { cn } from '../lib/utils'
import { Button } from './ui/button'
import { LeftSidebar, type NavPage } from './LeftSidebar'
import { RightSidebar } from './RightSidebar'
import { ToastViewport } from './ToastViewport'
import { TutorialCoachmark } from './TutorialCoachmark'
import type { ToastItem } from '../types/toast'
import { useTutorial } from '../hooks/useTutorial'
import type { SidebarLayout } from '../types/layout'

export interface AppShellProps {
  version: string
  page: NavPage | 'advanced'
  provider: boolean
  navigate: (page: NavPage) => void
  layout: SidebarLayout
  onToggleContext: () => void
  tutorial: ReturnType<typeof useTutorial>
  toasts: { visible: ToastItem[]; grouped: number; dismiss: (toast: ToastItem) => void }
  cipherReady: boolean | null
  correlationId: string
  eventCount: number
  children: ReactNode
  session: { name: string; expiresAt: number | string } | null
  busy: boolean
  onExit: () => void
  fullWidth?: boolean
  onToggleFullWidth?: () => void
  onOpenConnection: () => void
}

export function AppShell({ version, page, provider, navigate, layout, onToggleContext, tutorial, toasts, cipherReady, correlationId, eventCount, children, session, busy, onExit, fullWidth, onToggleFullWidth, onOpenConnection }: AppShellProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const shell = useRef<HTMLDivElement>(null)
  const contextPanel = useRef<HTMLElement>(null)
  const contextToggle = useRef<HTMLButtonElement>(null)
  const focusContext = useRef(false)
  useEffect(() => { heading.current?.focus() }, [page])
  useEffect(() => {
    if (!focusContext.current) return
    focusContext.current = false
    if (layout.contextOpen) contextPanel.current?.focus()
    else contextToggle.current?.focus({ preventScroll: true })
  }, [layout.contextOpen])
  const toggleContext = () => {
    focusContext.current = true
    onToggleContext()
  }
  return (
    <div ref={shell} className="domus-shell min-h-screen">
      <div className={cn("domus-shell__grid", !layout.contextOpen && "domus-shell__grid--no-context")}>
        <LeftSidebar active={isConnectionPage(page)} version={version} onConnection={onOpenConnection} />
        <div className="domus-shell__content min-w-0">
          <header className="domus-shell__header">
            <div className="domus-command-bar">
              <nav aria-label="Áreas do aplicativo">
                {utilityPages.map(destination => <Button type="button" key={destination} size="sm" variant="ghost" aria-current={page === destination ? 'page' : undefined} onClick={() => navigate(destination)}>{PAGE_LABELS[destination]}</Button>)}
              </nav>
              <div className="flex flex-wrap items-center gap-1">
                {onToggleFullWidth && (
                  <Button type="button" variant="ghost" size="icon" aria-pressed={fullWidth} aria-label={fullWidth ? 'Centralizar conteúdo' : 'Largura total'} onClick={onToggleFullWidth}>
                    {fullWidth ? <Minimize2 className="size-3.5" aria-hidden="true" /> : <Maximize2 className="size-3.5" aria-hidden="true" />}
                  </Button>
                )}
                <Button id="tutorial-trigger" type="button" variant="ghost" size="icon" aria-label="Abrir tutorial guiado" onClick={event => tutorial.start(event.currentTarget)}><CircleHelp aria-hidden="true" /></Button>
                <Button ref={contextToggle} type="button" variant="ghost" size="icon" aria-label="Contexto" aria-expanded={layout.contextOpen} aria-controls="context-sidebar" onClick={toggleContext}><PanelRight aria-hidden="true" /></Button>
              </div>
            </div>
          </header>
          <div className={cn("domus-page-heading", !fullWidth && "domus-page-heading--contained")}>
            <h1 ref={heading} tabIndex={-1}>{isConnectionPage(page) ? 'Conexão' : PAGE_LABELS[page]}</h1>
            {session && <div className="domus-user-session">
              <span className="break-words text-xs text-domus-muted"><strong className="text-domus-ink">{session.name}</strong> · até {new Date(session.expiresAt).toLocaleTimeString()}</span>
              <ConfirmAction variant="ghost" size="sm" disabled={busy} heading="Sair do modo prestador?" consequence="Seu acesso nesta janela será removido e qualquer atendimento local ativo será encerrado. Entre novamente para prestar suporte." onConfirm={onExit}>Sair e encerrar acesso</ConfirmAction>
            </div>}
          </div>
          <ToastViewport toasts={toasts.visible} grouped={toasts.grouped} dismiss={toasts.dismiss} />
          {tutorial.state.active && (
            <TutorialCoachmark
              active={tutorial.state.active}
              index={tutorial.state.index}
              scope={shell}
              page={page}
              provider={provider}
              navigate={navigate}
              onNext={tutorial.next}
              onPrevious={tutorial.previous}
              onGoTo={tutorial.goTo}
              onRestart={tutorial.restart}
              onTargetUnavailable={tutorial.targetUnavailable}
              onSkip={tutorial.skip}
              onFinish={tutorial.finish}
            />
          )}
          {children}
        </div>
        <RightSidebar panelRef={contextPanel} open={layout.contextOpen} provider={provider} cipherReady={cipherReady} correlationId={correlationId} eventCount={eventCount} onClose={toggleContext} />
      </div>
    </div>
  )
}

const utilityPages = ['history', 'agents', 'settings'] as const

export function isConnectionPage(page: NavPage | 'advanced') {
  return page === 'receive' || page === 'provide' || page === 'requests' || page === 'invitations' || page === 'connections'
}

const PAGE_LABELS: Record<NavPage | 'advanced', string> = {
  advanced: 'Ferramentas avançadas',
  receive: 'Receber suporte',
  requests: 'Pedidos recebidos',
  invitations: 'Convites e acessos',
  provide: 'Prestar suporte',
  connections: 'Computadores autorizados',
  history: 'Histórico',
  settings: 'Configurações',
  agents: 'Agentes',
}
