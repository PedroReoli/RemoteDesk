/**
 * DeviceGrid + SessionHistory — dashboards de dispositivos e histórico de sessões.
 * Fontes:
 * - MeshCentral views/default.handlebars: grade de dispositivos com badge online/offline,
 *   agrupamento por grupo, busca textual, contadores no header.
 * - RustDesk peer card: ID + alias + status + latência, ordenável.
 * - Guacamole history-recording-storage: histórico com usuário, início/fim, duração, replay.
 */
import { useMemo, useState } from 'react'
import type { DeviceItem } from './helpdeskTypes'
import { HelpdeskEmptyState } from './helpdeskTypes'

export function DeviceGrid({
  devices,
  onConnect,
}: {
  devices: DeviceItem[]
  onConnect?: (d: DeviceItem) => void
}) {
  const [query, setQuery] = useState('')
  const [onlyOnline, setOnlyOnline] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return devices
      .filter((d) => !onlyOnline || d.online)
      .filter((d) => !q || d.name.toLowerCase().includes(q) || d.group.toLowerCase().includes(q) || d.id.includes(q))
      .sort((a, b) => Number(b.online) - Number(a.online) || (a.latencyMs ?? 9999) - (b.latencyMs ?? 9999))
  }, [devices, query, onlyOnline])

  const online = devices.filter((d) => d.online).length

  return (
    <section aria-label="Dispositivos" data-testid="device-grid" className="bg-domus-surface border border-domus-border rounded-2xl p-4">
      <header className="flex flex-wrap items-center gap-3 mb-4">
        <h2 className="font-bold text-sm text-domus-ink">Dispositivos</h2>
        <span role="status" className="text-[11px] px-2 py-0.5 rounded-full bg-domus-success/15 text-domus-success border border-domus-success/30 font-semibold">
          {online}/{devices.length} online
        </span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por nome, grupo ou ID…" aria-label="Buscar dispositivos"
          className="ml-auto flex-1 min-w-[180px] max-w-xs bg-domus-paper border border-domus-border focus:border-domus-accent focus:outline-none rounded-xl px-3 py-2 text-xs text-domus-ink placeholder:text-domus-muted/40" />
        <label className="flex items-center gap-1.5 text-xs text-domus-muted cursor-pointer">
          <input type="checkbox" checked={onlyOnline} onChange={(e) => setOnlyOnline(e.target.checked)} className="accent-domus-accent" />
          Só online
        </label>
      </header>
      {filtered.length === 0 ? (
        <HelpdeskEmptyState title="Nenhum dispositivo" hint="Ajuste a busca ou desmarque o filtro 'só online'." />
      ) : (
        <ul role="list" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" aria-live="polite">
          {filtered.map((d) => (
            <li key={d.id}>
              <article className="bg-domus-paper border border-domus-border rounded-xl p-4 hover:border-domus-accent/50 transition group">
                <div className="flex items-center gap-2.5">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${d.online ? 'bg-domus-success motion-safe:animate-pulse motion-reduce:animate-none' : 'bg-domus-muted'}`}
                    role="status" aria-label={d.online ? 'Online' : 'Offline'} />
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-sm text-domus-ink truncate">{d.name}</h3>
                    <p className="text-[11px] text-domus-muted font-mono truncate">ID {d.id} • {d.group}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between mt-3 text-[11px] text-domus-muted">
                  <span>{d.online ? `${d.latencyMs ?? '—'} ms` : `visto ${d.lastSeen}`}</span>
                  <button onClick={() => onConnect?.(d)} disabled={!d.online}
                    className="px-3 py-1.5 rounded-lg bg-domus-accent text-domus-on-accent font-semibold text-xs disabled:opacity-40 disabled:cursor-not-allowed hover:bg-domus-accent/90 transition">
                    Conectar
                  </button>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export interface SessionRecord {
  id: string
  deviceName: string
  user: string
  startedAt: string
  durationMin: number
  hasRecording: boolean
}

export function SessionHistory({ sessions }: { sessions: SessionRecord[] }) {
  if (sessions.length === 0)
    return (
      <section aria-label="Histórico de sessões" className="bg-domus-surface border border-domus-border rounded-2xl p-4">
        <h2 className="font-bold text-sm text-domus-ink mb-2">Histórico</h2>
        <HelpdeskEmptyState title="Sem sessões ainda" hint="As sessões remotas concluídas aparecem aqui com duração e gravação." />
      </section>
    )
  return (
    <section aria-label="Histórico de sessões" className="bg-domus-surface border border-domus-border rounded-2xl overflow-hidden">
      <h2 className="font-bold text-sm text-domus-ink px-4 pt-4 pb-2">Histórico de sessões</h2>
      <ul role="list" className="divide-y divide-domus-border/60 max-h-[300px] overflow-y-auto">
        {sessions.map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-domus-paper/60 transition">
            <span className="w-8 h-8 rounded-lg bg-domus-paper border border-domus-border flex items-center justify-center text-sm shrink-0" aria-hidden="true">🖥️</span>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-domus-ink truncate">{s.deviceName} <span className="font-normal text-domus-muted">• {s.user}</span></p>
              <p className="text-[11px] text-domus-muted">{s.startedAt} • {s.durationMin} min {s.hasRecording && '• ⏺ gravada'}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
