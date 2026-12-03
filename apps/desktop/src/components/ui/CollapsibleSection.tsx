import type { ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'

interface Props {
  id: string
  title: string
  summary: string
  icon: ReactNode
  open: boolean
  onToggle: () => void
  attention?: boolean
  children: ReactNode
}

export function CollapsibleSection({
  id,
  title,
  summary,
  icon,
  open,
  onToggle,
  attention = false,
  children,
}: Props) {
  return (
    <section
      aria-labelledby={`${id}-btn`}
      className={`rounded-xl border transition-colors ${
        attention
          ? 'border-amber-400/50 bg-amber-500/5'
          : 'border-domus-border/80 bg-domus-surface/40'
      }`}
    >
      <button
        id={`${id}-btn`}
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left transition-colors hover:bg-domus-surface/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-domus-accent"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-domus-bg/60 text-domus-cyan">
            {icon}
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-domus-ink">{title}</h3>
            <p className="truncate text-xs text-domus-muted">{summary}</p>
          </div>
        </div>
        <span className="shrink-0 text-domus-muted" aria-hidden="true">
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        </span>
      </button>
      {open && (
        <div id={`${id}-panel`} className="border-t border-domus-border/60 px-4 py-3.5">
          {children}
        </div>
      )}
    </section>
  )
}
