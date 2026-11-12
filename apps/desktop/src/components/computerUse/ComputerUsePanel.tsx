import { useState } from 'react'
import { RemoteViewport } from './RemoteViewport'
import { AiActionPanel } from './AiActionPanel'
import { ActionHistory, SessionReplay } from './ActionHistory'
import { useMcpBridge } from '../../hooks/useMcpBridge'
import type { FrameData } from '../RemoteCanvasViewer'

export interface ComputerUsePanelProps {
  deviceId: string
  currentFrame: FrameData | null
  status: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'error'
  errorMessage?: string
  isReducedQuality?: boolean
}

export function ComputerUsePanel({ deviceId, currentFrame, status, errorMessage, isReducedQuality }: ComputerUsePanelProps) {
  const bridge = useMcpBridge(deviceId)
  const [view, setView] = useState<'control' | 'history'>('control')

  return (
    <div data-testid="computer-use-panel" className="flex h-full flex-col gap-3 p-4">
      <nav aria-label="Modos do computer-use" className="flex gap-2" role="tablist">
        {(
          [
            { id: 'control', label: 'Controle' },
            { id: 'history', label: 'Histórico' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={view === t.id}
            data-testid={`computer-use-tab-${t.id}`}
            onClick={() => setView(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              view === t.id
                ? 'bg-domus-accent text-domus-on-accent'
                : 'bg-domus-surface text-domus-muted hover:text-domus-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
        <span role="status" data-testid="computer-use-device" className="ml-auto self-center font-mono text-[11px] text-domus-muted">
          {deviceId || 'sem dispositivo'}
        </span>
      </nav>

      {view === 'control' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
          <RemoteViewport
            deviceId={deviceId}
            currentFrame={currentFrame}
            status={status}
            errorMessage={errorMessage}
            isReducedQuality={isReducedQuality}
          />
          <AiActionPanel deviceId={deviceId} onDispatch={bridge.dispatch} status={bridge.status} />
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          <ActionHistory history={bridge.history} />
          <SessionReplay sessions={[]} />
        </div>
      )}

      {bridge.error && (
        <p role="alert" data-testid="computer-use-error" className="rounded-lg border border-domus-danger/40 bg-domus-danger/10 px-3 py-2 text-xs text-domus-danger">
          {bridge.error}
        </p>
      )}
    </div>
  )
}
