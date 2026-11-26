import type { LucideIcon } from 'lucide-react'

export function EmptyState({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description: string }) {
  return (
    <div className="domus-motion-enter flex items-start gap-3 rounded-lg border border-dashed border-domus-border p-4">
      <Icon className="mt-0.5 size-5 shrink-0 text-domus-accent" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-semibold text-domus-ink">{title}</p>
        <p className="text-xs leading-5 text-domus-muted">{description}</p>
      </div>
    </div>
  )
}
