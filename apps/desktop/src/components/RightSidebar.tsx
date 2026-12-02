import type { Ref } from 'react'
import { PanelRightClose } from 'lucide-react'
import { Button } from './ui/button'

export interface RightSidebarProps {
  open: boolean
  provider: boolean
  cipherReady: boolean | null
  correlationId: string
  eventCount: number
  panelRef: Ref<HTMLElement>
  onClose: () => void
}

export function RightSidebar({ open, provider, cipherReady, correlationId, eventCount, panelRef, onClose }: RightSidebarProps) {
  return (
    <aside ref={panelRef} id="context-sidebar" hidden={!open} tabIndex={-1} className="domus-sidebar domus-sidebar--right domus-scroll domus-motion-enter min-w-0 space-y-3 p-4 text-xs" aria-labelledby="context-heading" onKeyDown={event => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        onClose()
      }
    }}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="context-heading" className="text-sm font-semibold text-domus-ink">Contexto da sessão</h2>
        <Button type="button" variant="ghost" size="icon" aria-label="Ocultar contexto" title="Recolhe o painel e devolve o foco ao botão Contexto." onClick={onClose}><PanelRightClose aria-hidden="true" /></Button>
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
