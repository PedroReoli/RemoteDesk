/**
 * TicketKanban — kanban por estado (GLPI src/Glpi/Features/Kanban.php + Item_Kanban.php).
 * Colunas por status, cards ordenáveis, keyboard move (acessível), contadores.
 */
import { useState } from 'react'
import { STATUS_META, type TicketItem, type TicketStatus } from './helpdeskTypes'

const COLUMNS: TicketStatus[] = ['new', 'open', 'pending', 'resolved', 'closed']

export function TicketKanban({
  tickets,
  onMove,
  onOpen,
}: {
  tickets: TicketItem[]
  onMove?: (id: string, to: TicketStatus) => void
  onOpen?: (t: TicketItem) => void
}) {
  const [dragId, setDragId] = useState<string | null>(null)

  const drop = (e: React.DragEvent, to: TicketStatus) => {
    e.preventDefault()
    const id = dragId ?? e.dataTransfer.getData('text/ticket-id')
    if (id && onMove) onMove(id, to)
    setDragId(null)
  }

  return (
    <section aria-label="Kanban de tickets" data-testid="ticket-kanban" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
      {COLUMNS.map((col) => {
        const cards = tickets.filter((t) => t.status === col)
        return (
          <div key={col}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => drop(e, col)}
            aria-label={`Coluna ${STATUS_META[col].label}, ${cards.length} tickets`}
            className="bg-domus-surface border border-domus-border rounded-2xl p-3 min-h-[220px] flex flex-col gap-2"
          >
            <header className="flex items-center justify-between px-1">
              <h3 className="text-xs font-bold uppercase tracking-wider text-domus-ink">{STATUS_META[col].label}</h3>
              <span role="status" className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-domus-paper text-domus-muted">{cards.length}</span>
            </header>
            {cards.map((t) => (
              <article key={t.id}
                draggable
                onDragStart={(e) => { setDragId(t.id); e.dataTransfer.setData('text/ticket-id', t.id) }}
                onClick={() => onOpen?.(t)}
                onKeyDown={(e) => {
                  const i = COLUMNS.indexOf(t.status)
                  if (e.key === 'ArrowRight' && i < COLUMNS.length - 1) onMove?.(t.id, COLUMNS[i + 1])
                  if (e.key === 'ArrowLeft' && i > 0) onMove?.(t.id, COLUMNS[i - 1])
                }}
                tabIndex={0} role="button" aria-label={`Mover ticket ${t.number} com setas, Enter para abrir`}
                className="bg-domus-paper border border-domus-border rounded-xl p-3 cursor-grab active:cursor-grabbing hover:border-domus-accent/50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-domus-accent"
              >
                <p className="text-xs font-mono text-domus-accent font-bold">#{t.number}</p>
                <p className="text-sm font-medium text-domus-ink line-clamp-2 mt-0.5">{t.title}</p>
                <p className="text-[11px] text-domus-muted mt-1 truncate">{t.group} • {t.owner ?? '—'}</p>
              </article>
            ))}
            {cards.length === 0 && (
              <p className="text-[11px] text-domus-muted/60 text-center py-6 border border-dashed border-domus-border rounded-xl">
                Arraste cards para cá
              </p>
            )}
          </div>
        )
      })}
    </section>
  )
}
