import { useState } from 'react'
import { ChevronDown, ChevronUp, Pause, Play, ShieldAlert, Square } from 'lucide-react'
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

const STATE_META: Record<string, { label: string; dot: string; ring: string }> = {
  ACTIVE: { label: 'Computer Use ativo', dot: 'bg-sky-400 shadow-[0_0_8px_#38bdf8]', ring: 'border-sky-400/40' },
  PAUSED: { label: 'Pausado', dot: 'bg-amber-400 shadow-[0_0_8px_#facc15]', ring: 'border-amber-400/40' },
  AWAITING_CONFIRMATION: { label: 'Aguardando confirmação', dot: 'bg-purple-400 shadow-[0_0_8px_#a855f7]', ring: 'border-purple-400/45' },
  STOPPING: { label: 'Encerrando', dot: 'bg-red-500', ring: 'border-red-500/40' },
  TERMINATED: { label: 'Sessão encerrada', dot: 'bg-red-500', ring: 'border-red-500/35' },
  ERROR: { label: 'Ação bloqueada', dot: 'bg-red-400', ring: 'border-red-400/40' },
  CONNECTED: { label: 'Conectado', dot: 'bg-emerald-400', ring: 'border-domus-border/80' },
  IDLE: { label: 'Inativo', dot: 'bg-slate-400', ring: 'border-domus-border/60' },
}

const LIFECYCLE_LABEL: Record<string, { text: string; variant: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  EXECUTING: { text: 'Executando', variant: 'neutral' },
  SUCCEEDED: { text: 'Concluído', variant: 'success' },
  FAILED: { text: 'Falhou', variant: 'danger' },
  DENIED: { text: 'Bloqueado', variant: 'warning' },
  PAUSED: { text: 'Pausado', variant: 'warning' },
  AWAITING_CONFIRMATION: { text: 'Confirmação', variant: 'warning' },
}

function formatTimer(seconds: number, infinite: boolean): string {
  if (infinite) return '∞'
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function DomusControlBar({ snapshot, busy, onPause, onResume, onTerminate }: Props) {
  const [expanded, setExpanded] = useState(false)
  if (!snapshot || !snapshot.settings.showControlBar || snapshot.state === 'IDLE') return null

  const meta = STATE_META[snapshot.state] ?? STATE_META.IDLE
  const isPaused = snapshot.state === 'PAUSED'
  const isEnded = snapshot.state === 'TERMINATED' || snapshot.state === 'STOPPING'
  const op = snapshot.currentOperation ?? snapshot.lastOperation
  const lifeMeta = op ? LIFECYCLE_LABEL[op.lifecycle] ?? { text: op.lifecycle, variant: 'neutral' as const } : null

  return (
    <aside
      aria-label="Central de controle Computer Use"
      className={`mx-auto w-full max-w-2xl rounded-[24px] border ${meta.ring} bg-[#0a101d]/95 px-4 py-3 text-slate-100 shadow-2xl backdrop-blur-md transition-all duration-200`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`size-2.5 shrink-0 rounded-full ${meta.dot}`} aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] text-slate-300">
              <span className="font-semibold tracking-wide text-white">DOMUS · {snapshot.agentName}</span>
              <span>·</span>
              <span>{meta.label}</span>
              <span className="font-mono text-slate-400">({formatTimer(snapshot.remainingSeconds, snapshot.infinite)})</span>
            </div>
            <p className="truncate text-sm font-medium text-white">
              {op ? op.intent : snapshot.humanPriorityPaused ? 'Pausado automaticamente (Human Priority)' : 'Supervisão pronta'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {lifeMeta && <Badge variant={lifeMeta.variant}>{lifeMeta.text}</Badge>}
          {snapshot.pendingConfirmation && (
            <Badge variant="warning" className="gap-1">
              <ShieldAlert className="size-3" aria-hidden="true" /> Aprovar
            </Badge>
          )}
          {!isEnded && (
            <>
              {isPaused ? (
                <Button type="button" size="sm" variant="default" className="rounded-full px-3" disabled={busy} onClick={onResume}>
                  <Play aria-hidden="true" /> Retomar
                </Button>
              ) : (
                <Button type="button" size="sm" variant="outline" className="rounded-full px-3" disabled={busy} onClick={onPause}>
                  <Pause aria-hidden="true" /> Pausar
                </Button>
              )}
              <Button type="button" size="sm" variant="danger" className="rounded-full px-3" disabled={busy} onClick={onTerminate}>
                <Square aria-hidden="true" /> Encerrar
              </Button>
            </>
          )}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-8 rounded-full text-slate-300 hover:bg-white/10"
            aria-label={expanded ? 'Recolher detalhes' : 'Expandir detalhes'}
            onClick={() => setExpanded(v => !v)}
          >
            {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="mt-2.5 space-y-1 border-t border-white/10 pt-2 text-xs text-slate-300">
          {op ? (
            <>
              <p><strong className="text-slate-100">Operação real:</strong> <span className="font-mono">{op.factual}</span></p>
              {op.outcomeMessage && <p className="text-rose-300">{op.outcomeMessage}</p>}
            </>
          ) : (
            <p className="text-slate-400">Nenhuma operação executada nesta sessão.</p>
          )}
          <p className="text-[11px] text-slate-400">Atalhos globais: Ctrl+Alt+Espaço (Pausar) · Ctrl+Alt+Esc (Encerrar)</p>
        </div>
      )}
    </aside>
  )
}
