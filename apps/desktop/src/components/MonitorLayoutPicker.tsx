import { useCallback, useEffect, useState } from 'react'
import { Check, Lock, Monitor, RefreshCw, ShieldOff } from 'lucide-react'
import { Button } from './ui/button'
import { Badge } from './ui/badge'
import { hasNativeAgent } from '../services/agentPairing'
import { listMonitors, type DisplayInfo } from '../services/tauriIpc'

interface Props {
  approvedMonitors: number[]
  selectedMonitorId?: number | null
  preparedMonitorId: number | null
  connected: boolean
  busy: boolean
  onPrepareMonitor: (monitorId: number) => void
  onAuthorizeFull?: () => void
  fullActionInHeader?: boolean
  onToggleMonitor: (monitorId: number, authorize: boolean, select?: boolean) => void
  onSelectMonitor: (monitorId: number) => void
}

function shortMonitorName(name: string, index: number): string {
  const cleaned = name.replace(/^\\\\\.\\/, '').trim()
  return cleaned || `Monitor ${index + 1}`
}

export function MonitorLayoutPicker({
  approvedMonitors,
  selectedMonitorId,
  preparedMonitorId,
  connected,
  busy,
  onPrepareMonitor,
  onAuthorizeFull,
  fullActionInHeader,
  onToggleMonitor,
  onSelectMonitor,
}: Props) {
  const [monitors, setMonitors] = useState<DisplayInfo[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    if (!hasNativeAgent()) return
    setLoading(true)
    setError('')
    try {
      const list = await listMonitors()
      setMonitors(Array.isArray(list) ? list : [])
    } catch {
      setError('Não foi possível listar os monitores do Windows.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const ordered = [...monitors].sort((a, b) => {
    const ax = a.x ?? 0
    const bx = b.x ?? 0
    if (ax !== bx) return ax - bx
    return (a.y ?? 0) - (b.y ?? 0)
  })
  const fullNeedsAuthorization = connected && onAuthorizeFull &&
    ordered.some(monitor => !approvedMonitors.includes(monitor.id))

  return (
    <div className="space-y-3 rounded-xl border border-domus-border bg-domus-surface/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-domus-ink">
          <Monitor className="size-4 text-domus-cyan" aria-hidden="true" />
          <span>Monitores físicos ({ordered.length})</span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={loading || busy}
          onClick={() => void refresh()}
        >
          <RefreshCw className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          Atualizar monitores
        </Button>
      </div>

      {error && <p className="text-xs text-domus-danger">{error}</p>}
      {fullNeedsAuthorization && !fullActionInHeader && <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-domus-muted">Autorize o perfil Completo para liberar todos os monitores nesta sessão.</p>
        <Button type="button" size="sm" disabled={busy} onClick={onAuthorizeFull}>Autorizar Completo nesta sessão</Button>
      </div>}

      {ordered.length === 0 && !loading ? (
        <p className="text-xs text-domus-muted">
          Nenhum monitor detectado. Clique em Atualizar monitores para tentar novamente.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ordered.map((mon, idx) => {
            const authorized = approvedMonitors.includes(mon.id)
            const selected = selectedMonitorId === mon.id
            const prepared = preparedMonitorId === mon.id
            const label = shortMonitorName(mon.name, idx)

            return (
              <div
                key={mon.id}
                className={`flex min-w-0 flex-col items-center rounded-xl border p-3 transition-colors ${
                  authorized
                    ? 'border-emerald-500/60 bg-emerald-500/5'
                    : 'border-dashed border-domus-border bg-domus-bg/40'
                }`}
              >
                {/* Visual monitor mock */}
                <div className="flex w-full flex-col items-center">
                  <div
                    className={`relative flex aspect-video w-full max-w-[220px] flex-col justify-between rounded-lg border-2 p-2.5 shadow-sm ${
                      authorized
                        ? selected
                          ? 'border-domus-cyan bg-gradient-to-br from-domus-cyan/20 via-domus-surface to-emerald-500/15'
                          : 'border-emerald-500/70 bg-gradient-to-br from-emerald-500/10 via-domus-surface to-domus-surface'
                        : 'border-domus-border bg-domus-surface/80 opacity-80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[11px] font-semibold text-domus-ink">
                        {idx + 1} · {label}
                      </span>
                      {mon.is_primary && (
                        <Badge variant="neutral" className="px-1.5 py-0 text-[10px]">
                          Principal
                        </Badge>
                      )}
                    </div>

                    <div className="my-1 flex flex-col items-center justify-center text-center">
                      <span className="font-mono text-[11px] font-medium text-domus-ink">
                        {mon.width} × {mon.height}
                      </span>
                      <span className="text-[10px] text-domus-muted">ID {mon.id}</span>
                    </div>

                    <div className="flex items-center justify-between gap-1">
                      <Badge
                        variant={authorized ? 'success' : 'neutral'}
                        className="px-1.5 py-0 text-[10px]"
                      >
                        {authorized ? 'Liberado' : 'Impedido'}
                      </Badge>
                      {selected && (
                        <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                          Em foco
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Monitor stand */}
                  <div className="h-2 w-4 bg-domus-border/80" aria-hidden="true" />
                  <div className="h-1 w-12 rounded-full bg-domus-border/80" aria-hidden="true" />
                </div>

                {/* Action buttons underneath the monitor */}
                <div className="mt-3 flex w-full flex-wrap items-center justify-center gap-2">
                  {!connected ? (
                    <Button type="button" size="sm" variant={prepared ? 'secondary' : 'outline'} aria-pressed={prepared} disabled={busy} onClick={() => onPrepareMonitor(mon.id)}>
                      {prepared ? 'Selecionado para autorização' : 'Selecionar para autorização'}
                    </Button>
                  ) : authorized ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        disabled={busy}
                        onClick={() => onToggleMonitor(mon.id, false)}
                      >
                        <ShieldOff aria-hidden="true" /> Impedir
                      </Button>
                      {!selected && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => onSelectMonitor(mon.id)}
                        >
                          <Check aria-hidden="true" /> Focar
                        </Button>
                      )}
                    </>
                  ) : fullNeedsAuthorization ? null : (
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      disabled={busy}
                      onClick={() => onToggleMonitor(mon.id, true, approvedMonitors.length === 0)}
                    >
                      <Lock aria-hidden="true" /> Liberar monitor
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
