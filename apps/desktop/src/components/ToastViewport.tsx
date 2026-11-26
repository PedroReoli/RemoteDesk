import { CheckCircle2, CircleAlert, Clock3, Info, TriangleAlert, X } from 'lucide-react'
import type { ToastItem, ToastKind } from '../types/toast'
import { cn } from '../lib/utils'

export interface ToastViewportProps {
  toasts: ToastItem[]
  grouped: number
  dismiss: (toast: ToastItem) => void
}

export function ToastViewport({ toasts, grouped, dismiss }: ToastViewportProps) {
  if (toasts.length === 0 && grouped === 0) return null
  return (
    <section className="domus-toast-viewport" aria-label="Notificações">
      {grouped > 0 && <p className="domus-toast domus-motion-enter rounded-lg px-3 py-2 text-[11px] text-domus-muted" role="status" aria-live="polite">+{grouped} notificação(ões) agrupada(s)</p>}
      {toasts.map(toast => {
        const { Icon, label } = TOAST_PRESENTATION[toast.kind]
        return <div key={toast.id} className={cn('domus-toast domus-motion-enter p-3 text-xs text-domus-ink', `domus-toast--${toast.kind}`)}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 [overflow-wrap:anywhere]" role={toast.kind === 'error' ? 'alert' : 'status'} aria-atomic="true">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {label}
              </div>
              <p className="text-xs font-medium">{toast.message}</p>
              {toast.detail && <p className="text-[11px] text-domus-muted">{toast.detail}</p>}
              {toast.correlationId && <p className="font-mono text-[10px] text-domus-muted">Correlação: {toast.correlationId}</p>}
            </div>
            <button type="button" className="domus-toast__close grid size-7 shrink-0 place-items-center rounded text-domus-muted" aria-label="Fechar notificação" onClick={() => dismiss(toast)}>
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      })}
    </section>
  )
}

const TOAST_PRESENTATION = {
  success: { Icon: CheckCircle2, label: 'Sucesso' },
  error: { Icon: CircleAlert, label: 'Erro' },
  warning: { Icon: TriangleAlert, label: 'Aviso' },
  info: { Icon: Info, label: 'Informação' },
  loading: { Icon: Clock3, label: 'Em andamento' },
} satisfies Record<ToastKind, { Icon: typeof Info; label: string }>
