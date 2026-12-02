import type { ReactNode } from 'react'
import { Alert } from './ui/alert'
import { Button } from './ui/button'

const REQUEST_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

export function diagnosticRequestId(value?: string): string | undefined {
  return value && REQUEST_ID.test(value) ? value : undefined
}

export function SupportFailure({ children, requestId, onCopy }: {
  children: ReactNode
  requestId?: string
  onCopy?: (requestId?: string) => void
}) {
  const reference = diagnosticRequestId(requestId)
  return <div className="space-y-2">
    <Alert role="alert" variant="danger">{children}</Alert>
    {onCopy && <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => onCopy(reference)}>Copiar diagnóstico</Button>
      {reference && <span className="min-w-0 break-all text-xs text-domus-muted">ID do pedido {reference}</span>}
    </div>}
  </div>
}
