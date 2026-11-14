/**
 * Helpdesk UI — padrões extraídos de 7 repos OSS (clone shallow em .temp/helpdesk/).
 * Fontes:
 * - Zammad (AGPL-3.0): app/assets/javascripts/app/controllers/ticket_overview/table.coffee —
 *   overview em tabela com colunas configuráveis (nº, título, estado, prioridade, grupo, dono, updated_at),
 *   ordenação por coluna, multi-seleção, bulk actions, keyboard navigation.
 * - osTicket (GPL-2.0): include/class.queue.php — filas salváveis (open/answered/overdue/closed),
 *   colunas dinâmicas, sort, filtros por staff/dept.
 * - GLPI (GPL-3.0): src/Glpi/Features/Kanban.php + src/Item_Kanban.php —
 *   kanban por estado com drag-and-drop, global kanban URL, filtros de plugin, ordenação de cards.
 * - Znuny (GPL-3.0): Kernel/Output/HTML/Templates/Standard/AgentTicketOverview{Small,Medium,Preview}.tt —
 *   3 densidades de lista (S/M/L), preview inline, navbar de paginação.
 * - FreeScout (hindhighlight/freescout): módulos de mailbox/conversation — lista de conversas
 *   com avatar, snippet, unread badge, star, responsivo (lista vira detalhe em mobile).
 * - MeshCentral (Apache-2.0, via .temp/helpdesk-repos): views/default.handlebars —
 *   grade de dispositivos com badge de estado online/offline, agrupamento, busca.
 * - Guacamole (Apache-2.0, via .temp/helpdesk-repos): history-recording + recent connections —
 *   histórico de sessões com thumbnail, duração, usuário, replay; lista de conexões recentes.
 * - RustDesk (AGPL-3.0, via .temp/helpdesk-repos): peer card com ID, alias, status online,
 *   tags, sort por latência.
 */
import { ClipboardList } from 'lucide-react'
import { Button } from '../ui/button'

export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent'
export type TicketStatus = 'new' | 'open' | 'pending' | 'resolved' | 'closed'

export interface TicketItem {
  id: string
  number: number
  title: string
  status: TicketStatus
  priority: TicketPriority
  group: string
  owner?: string
  updatedAt: string
  unread?: boolean
}

export interface DeviceItem {
  id: string
  name: string
  group: string
  online: boolean
  latencyMs?: number
  lastSeen: string
}

export const STATUS_META: Record<TicketStatus, { label: string; className: string }> = {
  new: { label: 'Novo', className: 'bg-domus-info/15 text-domus-info border-domus-info/30' },
  open: { label: 'Aberto', className: 'bg-domus-accent/15 text-domus-accent border-domus-accent/30' },
  pending: { label: 'Pendente', className: 'bg-domus-warning/15 text-domus-warning border-domus-warning/30' },
  resolved: { label: 'Resolvido', className: 'bg-domus-success/15 text-domus-success border-domus-success/30' },
  closed: { label: 'Fechado', className: 'bg-domus-paper text-domus-muted border-domus-border' },
}

export const PRIORITY_META: Record<TicketPriority, { label: string; dot: string }> = {
  low: { label: 'Baixa', dot: 'bg-domus-muted' },
  normal: { label: 'Normal', dot: 'bg-domus-info' },
  high: { label: 'Alta', dot: 'bg-domus-warning' },
  urgent: { label: 'Urgente', dot: 'bg-domus-danger' },
}

export function StatusBadge({ status }: { status: TicketStatus }) {
  const meta = STATUS_META[status]
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${meta.className}`}
    >
      {meta.label}
    </span>
  )
}

export function PriorityDot({ priority, showLabel = false }: { priority: TicketPriority; showLabel?: boolean }) {
  const meta = PRIORITY_META[priority]
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-domus-muted" title={`Prioridade: ${meta.label}`}>
      <span className={`w-2 h-2 rounded-full ${meta.dot}`} aria-hidden="true" />
      {showLabel && <span>{meta.label}</span>}
    </span>
  )
}

/** Empty state acessível (padrão FreeScout/Zammad: ícone + ação primária). */
export function HelpdeskEmptyState({
  title,
  hint,
  actionLabel,
  onAction,
}: {
  title: string
  hint: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div role="status" className="flex flex-col items-center justify-center py-12 px-6 text-center" data-testid="helpdesk-empty">
      <div className="w-12 h-12 rounded-2xl bg-domus-paper border border-domus-border flex items-center justify-center text-2xl mb-4" aria-hidden="true">
        <ClipboardList className="size-5" />
      </div>
      <h3 className="font-semibold text-domus-ink text-sm">{title}</h3>
      <p className="text-xs text-domus-muted mt-1 max-w-xs">{hint}</p>
      {actionLabel && onAction && (
        <Button
          onClick={onAction}
          size="sm"
          className="mt-4"
        >
          {actionLabel}
        </Button>
      )}
    </div>
  )
}
