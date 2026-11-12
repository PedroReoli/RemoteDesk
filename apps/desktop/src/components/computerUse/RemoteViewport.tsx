import React, { useState } from 'react'
import { RemoteCanvasViewer } from '../RemoteCanvasViewer'
import { useMcpBridge } from '../../hooks/useMcpBridge'
import type { FrameData } from '../RemoteCanvasViewer'

export interface RemoteViewportProps {
  deviceId: string
  currentFrame: FrameData | null
  status: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'error'
  errorMessage?: string
  isReducedQuality?: boolean
}

export function RemoteCursor({ x, y, visible }: { x: number; y: number; visible: boolean }) {
  if (!visible) return null
  return (
    <div
      data-testid="remote-cursor"
      role="presentation"
      aria-hidden="true"
      className="pointer-events-none absolute z-20 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-domus-accent bg-domus-accent/30"
      style={{ left: `${x}%`, top: `${y}%` }}
    />
  )
}

export function RemoteViewport({ deviceId, currentFrame, status, errorMessage, isReducedQuality }: RemoteViewportProps) {
  const bridge = useMcpBridge(deviceId)
  const [cursor, setCursor] = useState({ x: 50, y: 50, visible: false })

  const handleMove = (e: React.MouseEvent) => {
    const el = e.currentTarget as HTMLElement
    const rect = el.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 100
    const y = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 100
    setCursor({ x, y, visible: true })
  }

  const handleClick = () => {
    void bridge.dispatch('click', { x_norm: cursor.x / 100, y_norm: cursor.y / 100, button: 'left' })
  }

  return (
    <section
      aria-label="Viewport de controle remoto (computer-use)"
      data-testid="computer-use-viewport"
      className="relative flex-1 overflow-hidden rounded-xl border border-domus-border bg-domus-bg"
      onMouseMove={handleMove}
      onMouseLeave={() => setCursor((c) => ({ ...c, visible: false }))}
      onClick={handleClick}
    >
      <RemoteCanvasViewer
        currentFrame={currentFrame}
        status={status}
        errorMessage={errorMessage}
        isReducedQuality={isReducedQuality}
      />
      <RemoteCursor x={cursor.x} y={cursor.y} visible={cursor.visible} />
      <div
        role="status"
        aria-live="polite"
        data-testid="mcp-bridge-status"
        data-bridge-status={bridge.status}
        className="absolute bottom-2 left-2 rounded-lg bg-domus-surface/90 px-2.5 py-1 text-[11px] text-domus-muted"
      >
        MCP: {bridge.status}
        {bridge.error ? ` — ${bridge.error}` : ''}
      </div>
      <div aria-live="polite" data-testid="computer-use-announcer" className="sr-only">
        {status === 'connected' ? 'Sessão remota conectada' : `Viewport: ${status}`}
      </div>
    </section>
  )
}
