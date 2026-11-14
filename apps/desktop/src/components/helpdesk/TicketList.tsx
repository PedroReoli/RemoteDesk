/**
 * TicketList — lista de tickets (Zammad table.coffee + osTicket class.queue.php + Znuny overview).
 * Colunas configuráveis, sort, multi-seleção + bulk, densidade S/M/L, aria, responsivo.
 */
import { useMemo, useState } from 'react'
import { STATUS_META, PRIORITY_META, type TicketItem, type TicketStatus } from './helpdeskTypes'
import { HelpdeskEmptyState } from './helpdeskTypes'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Label } from '../ui/label'
import { Select } from '../ui/select'

export type Density = 'small' | 'medium' | 'large'
export type SortKey = 'number' | 'title' | 'priority' | 'updatedAt'

const PRIORITY_ORDER = { urgent: 0, high: 1, normal: 2, low: 3 } as const

export function TicketList({
  tickets,
  density = 'medium',
  onOpen,
}: {
  tickets: TicketItem[]
  density?: Density
  onOpen?: (t: TicketItem) => void
}) {
  const [sortKey, setSortKey] = useState<SortKey>('updatedAt')
  const [sortDir, setSortDir] = useState<1 | -1>(-1)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [statusFilter, setStatusFilter] = useState<TicketStatus | 'all'>('all')

  const filtered = useMemo(() => {
    let rows = statusFilter === 'all' ? tickets : tickets.filter((t) => t.status === statusFilter)
    rows = [...rows].sort((a, b) => {
      if (sortKey === 'priority') return (PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]) * sortDir
      if (sortKey === 'number') return (a.number - b.number) * sortDir
      if (sortKey === 'title') return a.title.localeCompare(b.title) * sortDir
      return a.updatedAt.localeCompare(b.updatedAt) * sortDir
    })
    return rows
  }, [tickets, statusFilter, sortKey, sortDir])

  const toggleSelect = (id: string) => {
    setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }

  return (
    <section aria-label="Lista de tickets" data-testid="ticket-list" className="bg-domus-surface border border-domus-border rounded-2xl overflow-hidden">
      {/* Filtros por fila — osTicket queues */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-domus-border overflow-x-auto" role="tablist" aria-label="Filas">
        {(['all', 'new', 'open', 'pending', 'resolved', 'closed'] as const).map((s) => (
          <Button key={s} role="tab" size="sm" variant={statusFilter === s ? 'default' : 'ghost'} aria-selected={statusFilter === s}
            onClick={() => setStatusFilter(s)}
            className="whitespace-nowrap">
            {s === 'all' ? 'Todas' : STATUS_META[s].label}
          </Button>
        ))}
        <Label htmlFor="ticket-sort" className="sr-only">Ordenar tickets por</Label>
        <Select id="ticket-sort" aria-label="Ordenar tickets por" value={sortKey} onChange={(event) => setSortKey(event.target.value as SortKey)} className="ml-auto h-9 min-h-9 w-auto text-xs">
          <option value="updatedAt">Atualização</option><option value="priority">Prioridade</option><option value="number">Número</option><option value="title">Título</option>
        </Select>
        <Button type="button" size="sm" variant="outline" aria-label={sortDir === 1 ? 'Ordem crescente' : 'Ordem decrescente'} onClick={() => setSortDir((value) => value === 1 ? -1 : 1)}>
          {sortDir === 1 ? 'Crescente' : 'Decrescente'}
        </Button>
        {selected.size > 0 && (
          <span role="status" className="text-xs text-domus-accent font-semibold whitespace-nowrap">
            {selected.size} selecionado(s)
          </span>
        )}
      </div>

      {filtered.length === 0 ? (
        <HelpdeskEmptyState title="Nenhum ticket aqui" hint="Ajuste o filtro de fila ou crie um novo ticket para começar." />
      ) : (
        <ul role="list" className="divide-y divide-domus-border/60 max-h-[420px] overflow-y-auto" aria-live="polite">
          {filtered.map((t) => (
            <li key={t.id}>
              <article
                onClick={() => onOpen?.(t)}
                onKeyDown={(e) => e.key === 'Enter' && onOpen?.(t)}
                tabIndex={0} role="button" aria-label={`Ticket ${t.number}: ${t.title}`}
                className={`flex items-center gap-3 w-full text-left hover:bg-domus-paper/60 transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-domus-accent ${density === 'small' ? 'px-4 py-2' : density === 'large' ? 'px-4 py-4' : 'px-4 py-3'}`}
              >
                <Checkbox aria-label={`Selecionar ticket ${t.number}`}
                  checked={selected.has(t.id)} onClick={(e) => e.stopPropagation()}
                  onChange={() => toggleSelect(t.id)} className="shrink-0" />
                <span className={`font-mono font-bold text-domus-accent shrink-0 ${density === 'small' ? 'text-xs' : 'text-sm'}`}>#{t.number}</span>
                <span className="w-2 h-2 rounded-full shrink-0" title={PRIORITY_META[t.priority].label} aria-label={`Prioridade ${PRIORITY_META[t.priority].label}`} style={{ background: 'currentColor' }}>
                  <span className={`block w-2 h-2 rounded-full ${PRIORITY_META[t.priority].dot}`} />
                </span>
                <div className="flex-1 min-w-0">
                  <p className={`font-medium text-domus-ink truncate ${density === 'small' ? 'text-xs' : 'text-sm'}`}>
                    {t.unread && <span className="inline-block w-2 h-2 rounded-full bg-domus-accent mr-1.5" aria-label="Não lido" />}
                    {t.title}
                  </p>
                  {density !== 'small' && (
                    <p className="text-[11px] text-domus-muted truncate">{t.group} • {t.owner ?? 'Sem dono'} • {t.updatedAt}</p>
                  )}
                </div>
                <span className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold shrink-0 ${STATUS_META[t.status].className}`}>
                  {STATUS_META[t.status].label}
                </span>
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
