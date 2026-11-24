import { Button } from './ui/button'

export interface RightSidebarProps {
  open: boolean
  provider: boolean
  cipherReady: boolean | null
  correlationId: string
  eventCount: number
  onToggle: () => void
}

export function RightSidebar({ open, provider, cipherReady, correlationId, eventCount, onToggle }: RightSidebarProps) {
  if (!open) return <Button type="button" variant="outline" size="sm" className="domus-control fixed right-3 top-3 z-40" aria-expanded={false} aria-controls="context-sidebar" onClick={onToggle}>Mostrar contexto</Button>
  return (
    <aside id="context-sidebar" className="domus-sidebar domus-sidebar--right domus-scroll flex flex-col gap-3 overflow-y-auto border-l p-4 text-xs" aria-label="Contexto da sessão">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-domus-ink">Contexto</h2>
        <Button type="button" variant="ghost" size="sm" className="domus-control" aria-expanded onClick={onToggle}>Ocultar</Button>
      </div>
      <section className="rounded-xl border border-domus-border bg-domus-surface/60 p-3">
        <h3 className="font-semibold text-domus-ink">Modo atual</h3>
        <p className="mt-1 text-domus-muted">{provider ? 'Prestador de suporte' : 'Recebendo suporte'}</p>
      </section>
      <section className="rounded-xl border border-domus-border bg-domus-surface/60 p-3">
        <h3 className="font-semibold text-domus-ink">Canal cifrado</h3>
        <p className={cipherReady === true ? 'domus-context-badge mt-1 inline-flex rounded-full px-2 py-1' : 'mt-1 text-domus-muted'}>
          {cipherReady === true ? 'Confirmado' : cipherReady === false ? 'Em preparação' : 'Sem sessão ativa'}
        </p>
        <p className="mt-2 break-all font-mono text-[10px] text-domus-muted">Correlação: {correlationId}</p>
      </section>
      <section className="rounded-xl border border-domus-border bg-domus-surface/60 p-3">
        <h3 className="font-semibold text-domus-ink">Segurança</h3>
        <p className="mt-1 text-domus-muted">Aprovação humana local, identidade conferida e consentimento por monitor. Nenhum segredo aparece nos logs.</p>
      </section>
      <section className="rounded-xl border border-domus-border bg-domus-surface/60 p-3">
        <h3 className="font-semibold text-domus-ink">Eventos locais</h3>
        <p className="mt-1 text-domus-muted">{eventCount} registrado(s) nesta sessão.</p>
      </section>
    </aside>
  )
}
