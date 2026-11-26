import { RefreshCw } from 'lucide-react'

export function LoadingState({ children }: { children: string }) {
  return (
    <p role="status" className="domus-motion-enter flex items-center gap-2 text-domus-muted">
      <RefreshCw className="size-4 shrink-0" aria-hidden="true" />
      {children}
    </p>
  )
}
