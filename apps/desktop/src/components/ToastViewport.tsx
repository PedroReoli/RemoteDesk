import { X } from 'lucide-react'
import type { ToastItem } from '../types/toast'
import { cn } from '../lib/utils'

export interface ToastViewportProps {
  toasts: ToastItem[]
  grouped: number
  dismiss: (id: string) => void
}

export function ToastViewport({ toasts, grouped, dismiss }: ToastViewportProps) {
  return (
    <div className="domus-toast-viewport">
      {grouped > 0 && <p className="domus-toast rounded-lg px-3 py-2 text-[11px] text-domus-muted" role="status" aria-live="polite">+{grouped} notificação(ões) agrupada(s)</p>}
      {toasts.map(toast => (
        <div key={toast.id} className={cn('domus-toast p-3 text-xs text-domus-ink', `domus-toast--${toast.kind}`)} role={toast.kind === 'error' ? 'alert' : 'status'} aria-live={toast.kind === 'error' ? 'assertive' : 'polite'} aria-atomic="true">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium">{toast.message}</p>
              {toast.detail && <p className="mt-1 break-words text-[11px] text-domus-muted">{toast.detail}</p>}
              {toast.correlationId && <p className="mt-1 font-mono text-[10px] text-domus-muted">Correlação: {toast.correlationId}</p>}
            </div>
            <button type="button" className="domus-toast__close rounded p-1 text-domus-muted" aria-label="Fechar notificação" onClick={() => dismiss(toast.id)}>
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
