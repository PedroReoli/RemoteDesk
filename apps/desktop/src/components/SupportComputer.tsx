import { ArrowLeftRight, Monitor } from 'lucide-react'

export function SupportComputer({ label }: { label: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 text-center">
      <div className="grid h-14 w-20 place-items-center rounded-xl border border-domus-accent/25 bg-domus-accent-soft text-domus-accent" aria-hidden="true">
        <Monitor className="size-8" strokeWidth={1.5} />
      </div>
      <span className="break-words text-xs font-semibold text-domus-ink">{label}</span>
    </div>
  )
}

export function SupportConnectionDiagram({ peer }: { peer: string }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-4 rounded-xl border border-domus-border bg-domus-surface p-4">
      <SupportComputer label="Este computador" />
      <ArrowLeftRight className="size-6 shrink-0 text-domus-accent motion-safe:animate-pulse" aria-hidden="true" />
      <SupportComputer label={peer} />
    </div>
  )
}
