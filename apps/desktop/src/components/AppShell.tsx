import { ConfirmAction } from './ui/confirm-action'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'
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
  mcpPaired?: boolean
  fullWidth?: boolean
  onToggleFullWidth?: () => void
}

export function AppShell({ version, page, provider, navigate, layout, onToggleContext, tutorial, toasts, cipherReady, correlationId, eventCount, children, session, busy, onExit, mcpPaired, fullWidth, onToggleFullWidth }: AppShellProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const shell = useRef<HTMLDivElement>(null)
  const contextPanel = useRef<HTMLElement>(null)
  const contextToggle = useRef<HTMLButtonElement>(null)
  const focusContext = useRef(false)
  const [compactNav, setCompactNav] = useState(() => window.matchMedia('(max-width: 767px)').matches)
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
      <div className={cn("domus-shell__grid", compactNav && "domus-shell__grid--compact", !layout.contextOpen && "domus-shell__grid--no-context")}>
        <LeftSidebar provider={provider} page={page === 'advanced' ? 'settings' : page} version={version} navigate={destination => {
          if (window.matchMedia('(max-width: 767px)').matches) setCompactNav(true)
          navigate(destination)
        }} mcpPaired={mcpPaired} compact={compactNav} onToggleCompact={() => setCompactNav(value => !value)} onStartTutorial={trigger => tutorial.start(trigger)} />
        <div className="domus-shell__content min-w-0">
          <header className="domus-shell__header border-b border-domus-border bg-domus-surface/50 px-4 py-3 md:px-6">
            <div className={cn("flex flex-wrap items-center justify-between gap-2", fullWidth ? "w-full max-w-none" : "mx-auto max-w-5xl")}>
              <h1 ref={heading} tabIndex={-1} className="rounded text-2xl font-semibold tracking-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">{PAGE_LABELS[page]}</h1>
              <div className="flex flex-wrap items-center gap-2">
                {onToggleFullWidth && (
                  <Button type="button" variant="outline" size="sm" aria-pressed={fullWidth} title={fullWidth ? 'Centralizar conteúdo' : 'Expandir para largura completa'} onClick={onToggleFullWidth}>
                    {fullWidth ? <Minimize2 className="size-3.5" aria-hidden="true" /> : <Maximize2 className="size-3.5" aria-hidden="true" />}
                    {fullWidth ? 'Centralizado' : 'Largura total'}
                  </Button>
                )}
                <Button id="tutorial-help" type="button" variant="outline" size="sm" aria-label="Abrir tutorial guiado" title="Mostra, passo a passo, como receber e prestar suporte." className="domus-control h-8 w-8 p-0" onClick={event => tutorial.start(event.currentTarget)}>?</Button>
                {session && <span className="text-xs text-domus-muted">Prestador: <strong className="text-domus-ink">{session.name}</strong> · até {new Date(session.expiresAt).toLocaleTimeString()}</span>}
                <Button ref={contextToggle} type="button" variant="outline" size="sm" aria-expanded={layout.contextOpen} aria-controls="context-sidebar" title="Mostra o modo de suporte, o estado da conexão e os eventos locais." onClick={toggleContext}>Contexto</Button>
                {session && <ConfirmAction variant="outline" size="sm" disabled={busy} heading="Sair do modo prestador?" consequence="Seu acesso nesta janela será removido e qualquer atendimento local ativo será encerrado. Entre novamente para prestar suporte." onConfirm={onExit}>Sair e encerrar acesso</ConfirmAction>}
              </div>
            </div>
          </header>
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
