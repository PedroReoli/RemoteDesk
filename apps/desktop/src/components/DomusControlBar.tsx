import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { ControlBarSnapshot } from '../hooks/useMcpPairing'

interface Props {
  snapshot: ControlBarSnapshot | null
  busy: boolean
  onPause: () => void
  onResume: () => void
  onTerminate: () => void
}

const STATE_DOT: Record<string, { label: string; dot: string }> = {
  ACTIVE: { label: 'Ativo', dot: 'bg-sky-400 shadow-[0_0_6px_#38bdf8]' },
  PAUSED: { label: 'Pausado', dot: 'bg-amber-400 shadow-[0_0_6px_#facc15]' },
  AWAITING_CONFIRMATION: { label: 'Confirmar', dot: 'bg-purple-400 shadow-[0_0_6px_#a855f7]' },
  ERROR: { label: 'Bloqueado', dot: 'bg-rose-400' },
  CONNECTED: { label: 'Conectado', dot: 'bg-slate-400' },
}

export function DomusControlBar({ snapshot, busy, onPause, onResume, onTerminate }: Props) {
  const [expanded, setExpanded] = useState(false)
  if (
    !snapshot ||
    !snapshot.settings.showControlBar ||
    snapshot.state === 'IDLE' ||
    snapshot.state === 'TERMINATED' ||
    snapshot.state === 'STOPPING'
  ) {
    return null
  }

  const op = snapshot.currentOperation ?? snapshot.lastOperation
  const isPaused = snapshot.state === 'PAUSED'
  const isFailed = op && (op.lifecycle === 'FAILED' || op.lifecycle === 'DENIED')
  const isDone = op && op.lifecycle === 'SUCCEEDED' && snapshot.state !== 'ACTIVE'

  const status = isPaused
    ? STATE_DOT.PAUSED
    : snapshot.state === 'AWAITING_CONFIRMATION'
      ? STATE_DOT.AWAITING_CONFIRMATION
      : isFailed
        ? { label: 'Bloqueado', dot: 'bg-rose-400' }
        : isDone
          ? { label: 'Concluído', dot: 'bg-emerald-400' }
          : STATE_DOT[snapshot.state] ?? STATE_DOT.CONNECTED

  const pauseKey = snapshot.settings.simpleHotkeysEnabled ? 'Space' : 'Ctrl+Alt+Espaço'
  const stopKey = snapshot.settings.simpleHotkeysEnabled ? 'Esc' : 'Ctrl+Alt+Esc'

  return (
    <aside
      aria-label="Popup de intenção Computer Use"
      className="mx-auto w-full max-w-[356px] rounded-[22px] border border-sky-400/25 bg-[#0a101d]/95 px-3.5 py-2.5 text-slate-100 shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md transition-all duration-200"
    >
      {/* Região 1: Cabeçalho */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="font-semibold tracking-wide text-sky-300">DOMUS</span>
          <span className="text-slate-500">·</span>
          <span className="truncate font-medium text-slate-300">{snapshot.agentName}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className={`size-2 rounded-full ${status.dot}`} aria-hidden="true" />
          <span className="text-[11px] font-medium text-slate-200">{status.label}</span>
          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            className="ml-0.5 rounded-full p-0.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400"
            aria-expanded={expanded}
          >
            {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>
        </div>
      </div>

      {/* Região 2: Intenção principal */}
      <p
        title={op?.intent ?? undefined}
        className="mt-1.5 truncate text-[13px] font-medium leading-snug text-white"
      >
        {op ? op.intent : snapshot.humanPriorityPaused ? 'Aguardando usuário' : 'Supervisão pronta'}
      </p>

      {/* Modo expandido sob demanda */}
      {expanded && op && (
        <div className="mt-2 space-y-0.5 border-t border-white/10 pt-1.5 text-[11px] text-slate-300">
          <p className="truncate font-mono text-slate-400">{op.factual}</p>
          {op.outcomeMessage && <p className="text-rose-300">{op.outcomeMessage}</p>}
        </div>
      )}

      {/* Região 3: Rodapé com teclas físicas compactas */}
      <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-slate-300">
        <button
          type="button"
          disabled={busy}
          onClick={isPaused ? onResume : onPause}
          className="inline-flex items-center gap-1.5 rounded-md transition-colors hover:text-white disabled:opacity-50"
        >
          <kbd className="rounded-[5px] border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
            {pauseKey}
          </kbd>
          <span>{isPaused ? 'Retomar' : 'Pausar'}</span>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={onTerminate}
          className="inline-flex items-center gap-1.5 rounded-md transition-colors hover:text-rose-300 disabled:opacity-50"
        >
          <kbd className="rounded-[5px] border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
            {stopKey}
          </kbd>
          <span>Encerrar</span>
        </button>
      </div>
    </aside>
  )
}
