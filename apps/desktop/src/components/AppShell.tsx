import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '../lib/utils'
import { Button } from './ui/button'
import { LeftSidebar, type NavPage } from './LeftSidebar'
import { RightSidebar } from './RightSidebar'
import { ToastViewport } from './ToastViewport'
import { TutorialCoachmark } from './TutorialCoachmark'
import { useToasts } from '../hooks/useToasts'
import { useTutorial } from '../hooks/useTutorial'
import type { SidebarLayout } from '../types/layout'

export interface AppShellProps {
  version: string
  page: NavPage | 'advanced'
  provider: boolean
  navigate: (page: NavPage) => void
  layout: SidebarLayout
  onToggleContext: () => void
  onNavigate: (page: NavPage) => void
  tutorial: ReturnType<typeof useTutorial>
  toasts: ReturnType<typeof useToasts>
  cipherReady: boolean | null
  correlationId: string
  eventCount: number
  children: ReactNode
  session: { name: string; expiresAt: number | string } | null
  busy: boolean
  onExit: () => void
}

export function AppShell({ version, page, provider, navigate, layout, onToggleContext, onNavigate, tutorial, toasts, cipherReady, correlationId, eventCount, children, session, busy, onExit }: AppShellProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [page])
  const cipherAnchor = (
    <span id="tutorial-session" className="domus-context-badge rounded-full border px-2 py-0.5 text-[11px] font-semibold">
      {provider ? 'Modo prestador ativado' : 'Modo receber suporte'}
    </span>
  )
  return (
    <div className="domus-shell domus-motion domus-motion-enter min-h-screen">
      <div className={cn("domus-shell__grid", !layout.contextOpen && "domus-shell__grid--no-context")}>
        <LeftSidebar provider={provider} page={page === 'advanced' ? 'settings' : page} version={version} navigate={navigate} onNavigate={onNavigate} onStartTutorial={trigger => tutorial.start(trigger)} />
        <div className="domus-shell__content min-w-0">
          <header className="domus-shell__header border-b border-domus-border bg-domus-surface/50 px-4 py-3 md:px-6">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2">
              <h1 ref={heading} tabIndex={-1} className="rounded text-base font-semibold tracking-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">{PAGE_LABELS[page]}</h1>
              <div className="flex flex-wrap items-center gap-2">
                <Button id="tutorial-help" type="button" variant="outline" size="sm" aria-label="Abrir tutorial guiado" title="Abrir tutorial guiado" className="domus-control h-8 w-8 p-0" onClick={event => tutorial.start(event.currentTarget)}>?</Button>
                {session && <span className="text-xs text-domus-muted">Prestador: <strong className="text-domus-ink">{session.name}</strong> · até {new Date(session.expiresAt).toLocaleTimeString()}</span>}
                {cipherAnchor}
                <span id="session-stop">
                  {session && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onExit}>Sair e encerrar acesso</Button>}
                </span>
              </div>
            </div>
          </header>
          {children}
        </div>
        <RightSidebar open={layout.contextOpen} provider={provider} cipherReady={cipherReady} correlationId={correlationId} eventCount={eventCount} onToggle={onToggleContext} />
      </div>
      <ToastViewport toasts={toasts.visible} grouped={toasts.grouped} dismiss={toasts.dismiss} />
      {tutorial.state.active && (
        <TutorialCoachmark
          active={tutorial.state.active}
          index={tutorial.state.index}
          onNext={tutorial.next}
          onPrevious={tutorial.previous}
          onGoTo={tutorial.goTo}
          onSkip={tutorial.skip}
          onFinish={tutorial.finish}
        />
      )}
    </div>
  )
}

const PAGE_LABELS: Record<NavPage | 'advanced', string> = {
  advanced: 'Ferramentas avançadas',
  receive: 'Receber suporte',
  provide: 'Prestar suporte',
  connections: 'Computadores autorizados',
  history: 'Histórico',
  settings: 'Configurações',
}
