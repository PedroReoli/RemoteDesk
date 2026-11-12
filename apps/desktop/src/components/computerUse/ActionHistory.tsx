import type { McpActionRecord } from '../../hooks/useMcpBridge'

export function ActionHistory({ history }: { history: McpActionRecord[] }) {
  return (
    <section
      aria-label="Histórico de ações (computer-use)"
      data-testid="computer-use-history"
      className="rounded-xl border border-domus-border bg-domus-surface p-4"
    >
      <header className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-bold text-domus-ink">Histórico</h2>
        <span role="status" data-testid="history-count" className="text-[11px] text-domus-muted">
          {history.length} ações
        </span>
      </header>
      {history.length === 0 ? (
        <p data-testid="history-empty" className="py-4 text-center text-xs text-domus-muted">
          Nenhuma ação registrada nesta sessão.
        </p>
      ) : (
        <ul role="list" aria-live="polite" className="max-h-48 space-y-1.5 overflow-y-auto">
          {history.map((h) => (
            <li
              key={h.id}
              data-testid={`history-item-${h.id}`}
              className="flex items-center justify-between gap-2 rounded-lg bg-domus-paper px-2.5 py-1.5 text-[11px]"
            >
              <span className="font-mono text-domus-ink">{h.command}</span>
              <span
                role="status"
                data-status={h.status}
                className={
                  h.status === 'sent'
                    ? 'text-domus-success'
                    : h.status === 'error'
                      ? 'text-domus-danger'
                      : 'text-domus-warning'
                }
              >
                {h.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export interface ReplayEntry {
  id: string
  label: string
  at: string
}

export function SessionReplay({
  sessions,
  onReplay,
}: {
  sessions: ReplayEntry[]
  onReplay?: (id: string) => void
}) {
  return (
    <section
      aria-label="Replay de sessão (computer-use)"
      data-testid="computer-use-replay"
      className="rounded-xl border border-domus-border bg-domus-surface p-4"
    >
      <h2 className="mb-2 text-sm font-bold text-domus-ink">Replay</h2>
      {sessions.length === 0 ? (
        <p data-testid="replay-empty" className="py-4 text-center text-xs text-domus-muted">
          Sem gravações disponíveis para replay.
        </p>
      ) : (
        <ul role="list" className="space-y-1.5">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 rounded-lg bg-domus-paper px-2.5 py-1.5 text-[11px]">
              <span className="text-domus-ink">{s.label}</span>
              <button
                type="button"
                data-testid={`replay-${s.id}`}
                onClick={() => onReplay?.(s.id)}
                className="rounded-md border border-domus-border px-2 py-1 text-[11px] font-semibold text-domus-accent hover:border-domus-accent/60"
              >
                Reproduzir
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
