import { useState } from 'react'
import { Maximize2, Minimize2, Pause, Play, ShieldAlert, Square } from 'lucide-react'
import type { ControlBarSnapshot } from '../hooks/useMcpPairing'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

interface Props {
  snapshot: ControlBarSnapshot | null
  busy: boolean
  onPause: () => void
  onResume: () => void
  onTerminate: () => void
}

const STATE_STYLE: Record<string, { label: string; dot: string; badge: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  ACTIVE: { label: 'Controle ativo', dot: 'bg-sky-400 shadow-[0_0_8px_#38bdf8]', badge: 'success' },
  PAUSED: { label: 'Pausado', dot: 'bg-amber-400 shadow-[0_0_8px_#facc15]', badge: 'warning' },
  AWAITING_CONFIRMATION: { label: 'Aguardando confirmação', dot: 'bg-purple-400 shadow-[0_0_8px_#a855f7]', badge: 'warning' },
  STOPPING: { label: 'Encerrando', dot: 'bg-red-500', badge: 'danger' },
  TERMINATED: { label: 'Encerrado', dot: 'bg-red-500', badge: 'danger' },
  ERROR: { label: 'Erro', dot: 'bg-red-500', badge: 'danger' },
  CONNECTED: { label: 'Conectado', dot: 'bg-emerald-400', badge: 'neutral' },
  IDLE: { label: 'Inativo', dot: 'bg-slate-400', badge: 'neutral' },
}

function formatTimer(seconds: number, infinite: boolean): string {
  if (infinite) return '∞'
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function DomusControlBar({ snapshot, busy, onPause, onResume, onTerminate }: Props) {
  const [compact, setCompact] = useState(false)
  if (!snapshot || !snapshot.settings.showControlBar || snapshot.state === 'IDLE') return null

  const meta = STATE_STYLE[snapshot.state] ?? STATE_STYLE.IDLE
  const isPaused = snapshot.state === 'PAUSED'

  return (
    <aside
      aria-label="Central de controle Computer Use"
      className="rounded-xl border border-sky-500/40 bg-domus-surface/95 p-3 shadow-lg backdrop-blur-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`size-2.5 shrink-0 rounded-full ${meta.dot}`} aria-hidden="true" />
          <span className="text-xs font-bold tracking-wide text-domus-ink">DOMUS</span>
          <span className="text-xs text-domus-muted">|</span>
          <span className="truncate text-xs font-medium text-domus-ink">{snapshot.agentName}</span>
          <Badge variant={meta.badge}>{meta.label}</Badge>
          {snapshot.humanPriorityPaused && (
            <Badge variant="warning">Human Priority</Badge>
          )}
          {snapshot.pendingConfirmation && (
            <Badge variant="warning" className="gap-1">
              <ShieldAlert className="size-3" aria-hidden="true" /> Confirmação pendente
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="neutral" className="font-mono text-[11px]">
            {formatTimer(snapshot.remainingSeconds, snapshot.infinite)}
          </Badge>
          {isPaused ? (
            <Button type="button" size="sm" variant="default" disabled={busy} onClick={onResume}>
              <Play aria-hidden="true" /> Continuar
            </Button>
          ) : (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onPause}>
              <Pause aria-hidden="true" /> Pausar
            </Button>
          )}
          <Button type="button" size="sm" variant="danger" disabled={busy} onClick={onTerminate}>
            <Square aria-hidden="true" /> Encerrar
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={compact ? 'Expandir barra' : 'Compactar barra'}
            onClick={() => setCompact(v => !v)}
          >
            {compact ? <Maximize2 className="size-3.5" /> : <Minimize2 className="size-3.5" />}
          </Button>
        </div>
      </div>

      {!compact && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-domus-border/60 pt-2 text-xs">
          <div className="min-w-0 flex-1 space-y-0.5">
            {snapshot.currentOperation ? (
              <>
                <p className="truncate font-medium text-domus-ink">
                  Intenção: {snapshot.currentOperation.intent}
                </p>
                <p className="truncate font-mono text-[11px] text-domus-muted">
                  Operação real: {snapshot.currentOperation.factual}
                </p>
              </>
            ) : (
              <p className="text-domus-muted">
                {snapshot.humanPriorityPaused
                  ? 'Pausado automaticamente ao detectar movimento físico ou digitação.'
                  : 'Supervisão ativa. Nenhuma operação em execução no momento.'}
              </p>
            )}
          </div>
          <span className="text-[11px] text-domus-muted">
            Atalhos: Ctrl+Alt+Espaço (pausar) · Ctrl+Alt+Esc (encerrar)
          </span>
        </div>
      )}
    </aside>
  )
}
