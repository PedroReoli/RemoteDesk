/**
 * RemoteCanvasViewer Component
 * High-performance HTML5 Canvas viewer for remote desktop streams.
 * Conforms to ORIGINAL_REQUEST.md R2, RELATORIO-TIME-v2 §4 Fase 3,
 * and 02-PADROES-ARQUITETURA.md §3 (Domus Design Tokens: #0F273F, #153350, #FFDE59).
 */

import React, { useEffect, useRef, useState, useTransition } from 'react'
import { calculateCoordinateMapping } from '../hooks/useCoordinateMapper'
import {
  injectMouse,
  injectKeyboard,
  type KeyboardInputPayload,
} from '../services/tauriIpc'

// Domus Dark Petroleum institutional background color for 2D Canvas fallback
const DOMUS_BG_COLOR = (typeof document !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim() : '') || '#0F273F'

export interface FrameData {
  display_id: number
  width: number
  height: number
  format: 'jpeg' | string
  data: string // base64 payload
  timestamp: number
}

export type ViewerState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'ended'
  | 'error'

export interface RemoteCanvasViewerProps {
  currentFrame?: FrameData | null
  status: ViewerState
  isReducedQuality?: boolean
  errorMessage?: string
  onMouseEvent?: (event: { kind: string; xNorm: number; yNorm: number }) => void
  onKeyboardEvent?: (event: KeyboardInputPayload) => void
  enableIpcDispatch?: boolean
  className?: string
}

export const RemoteCanvasViewer: React.FC<RemoteCanvasViewerProps> = ({
  currentFrame,
  status,
  isReducedQuality = false,
  errorMessage,
  onMouseEvent,
  onKeyboardEvent,
  enableIpcDispatch = true,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [, startTransition] = useTransition()
  const [renderedFrameCount, setRenderedFrameCount] = useState<number>(0)

  // Renderizar o frame atual no canvas
  useEffect(() => {
    if (!currentFrame || !canvasRef.current) return

    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // Atualiza dimensões do buffer interno se necessário
    if (canvas.width !== currentFrame.width || canvas.height !== currentFrame.height) {
      canvas.width = currentFrame.width
      canvas.height = currentFrame.height
    }

    // Tentar desenhar imagem real se em ambiente browser com atob e Image
    if (
      typeof atob === 'function' &&
      typeof Image === 'function' &&
      currentFrame.data &&
      currentFrame.data.length > 50
    ) {
      try {
        const img = new Image()
        img.onload = () => {
          if (canvasRef.current) {
            const currentCtx = canvasRef.current.getContext('2d')
            currentCtx?.drawImage(img, 0, 0, canvas.width, canvas.height)
          }
        }
        img.src = `data:image/jpeg;base64,${currentFrame.data}`
      } catch {
        ctx.fillStyle = DOMUS_BG_COLOR
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
    } else {
      // Fallback em ambiente headless de testes ou frame simulado
      ctx.fillStyle = DOMUS_BG_COLOR
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }

    startTransition(() => {
      setRenderedFrameCount((prev) => prev + 1)
    })
  }, [currentFrame])

  // Helper para obter mapeamento de coordenadas do canvas
  const getMappingForEvent = (
    e: React.MouseEvent<HTMLCanvasElement>
  ) => {
    if (!canvasRef.current) {
      return { xNorm: 0, yNorm: 0, insideViewport: false }
    }
    const canvas = canvasRef.current
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top

    const remoteWidth = currentFrame?.width || (canvas.width > 0 ? canvas.width : 1920)
    const remoteHeight = currentFrame?.height || (canvas.height > 0 ? canvas.height : 1080)
    const canvasWidth = rect.width > 0 ? rect.width : canvas.width || 1920
    const canvasHeight = rect.height > 0 ? rect.height : canvas.height || 1080

    return calculateCoordinateMapping(x, y, {
      canvasWidth,
      canvasHeight,
      remoteWidth,
      remoteHeight,
    })
  }

  // Interação de Clique
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return
    const mapping = getMappingForEvent(e)

    onMouseEvent?.({ kind: 'click', xNorm: mapping.xNorm, yNorm: mapping.yNorm })

    if (enableIpcDispatch && mapping.insideViewport) {
      injectMouse({
        kind: 'click',
        x_norm: mapping.xNorm,
        y_norm: mapping.yNorm,
        button: 'left',
      }).catch(() => {})
    }
  }

  // Movimento do Cursor
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return
    const mapping = getMappingForEvent(e)

    if (!mapping.insideViewport) return

    onMouseEvent?.({ kind: 'move', xNorm: mapping.xNorm, yNorm: mapping.yNorm })

    if (enableIpcDispatch) {
      injectMouse({
        kind: 'move',
        x_norm: mapping.xNorm,
        y_norm: mapping.yNorm,
      }).catch(() => {})
    }
  }

  // Pressionar Botão do Mouse
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return
    const mapping = getMappingForEvent(e)

    if (!mapping.insideViewport) return

    const button = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left'
    onMouseEvent?.({ kind: 'down', xNorm: mapping.xNorm, yNorm: mapping.yNorm })

    if (enableIpcDispatch) {
      injectMouse({
        kind: 'down',
        x_norm: mapping.xNorm,
        y_norm: mapping.yNorm,
        button,
      }).catch(() => {})
    }
  }

  // Liberar Botão do Mouse
  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return
    const mapping = getMappingForEvent(e)

    if (!mapping.insideViewport) return

    const button = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left'
    onMouseEvent?.({ kind: 'up', xNorm: mapping.xNorm, yNorm: mapping.yNorm })

    if (enableIpcDispatch) {
      injectMouse({
        kind: 'up',
        x_norm: mapping.xNorm,
        y_norm: mapping.yNorm,
        button,
      }).catch(() => {})
    }
  }

  // Rolagem de Scroll do Mouse
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return
    const canvas = canvasRef.current
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top

    const remoteWidth = currentFrame?.width || (canvas.width > 0 ? canvas.width : 1920)
    const remoteHeight = currentFrame?.height || (canvas.height > 0 ? canvas.height : 1080)
    const canvasWidth = rect.width > 0 ? rect.width : canvas.width || 1920
    const canvasHeight = rect.height > 0 ? rect.height : canvas.height || 1080

    const mapping = calculateCoordinateMapping(x, y, {
      canvasWidth,
      canvasHeight,
      remoteWidth,
      remoteHeight,
    })

    if (enableIpcDispatch && mapping.insideViewport) {
      injectMouse({
        kind: 'scroll',
        x_norm: mapping.xNorm,
        y_norm: mapping.yNorm,
        delta_x: e.deltaX,
        delta_y: e.deltaY,
      }).catch(() => {})
    }
  }

  // Prevenir menu de contexto local no clique com botão direito
  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault()
  }

  // Entrada de Teclado
  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault()
    }
    const payload: KeyboardInputPayload = {
      kind: 'down',
      key: e.key,
      code: e.code,
      text: e.key.length === 1 ? e.key : undefined,
      alt: e.altKey,
      ctrl: e.ctrlKey,
      shift: e.shiftKey,
      meta: e.metaKey,
    }
    onKeyboardEvent?.(payload)
    if (enableIpcDispatch) {
      injectKeyboard(payload).catch(() => {})
    }
  }

  const handleKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const payload: KeyboardInputPayload = {
      kind: 'up',
      key: e.key,
      code: e.code,
      alt: e.altKey,
      ctrl: e.ctrlKey,
      shift: e.shiftKey,
      meta: e.metaKey,
    }
    onKeyboardEvent?.(payload)
    if (enableIpcDispatch) {
      injectKeyboard(payload).catch(() => {})
    }
  }

  return (
    <div
      role="region"
      aria-label="Transmissão Remota de Tela"
      className={`relative flex items-center justify-center w-full h-full bg-domus-bg overflow-hidden select-none ${className}`}
    >
      {/* Live accessibility announcements */}
      <div
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="a11y-status-announcer"
      >
        {status === 'connected' && 'Transmissão remota conectada.'}
        {status === 'reconnecting' && 'Conexão instável. Reconectando ao agente remoto...'}
        {status === 'error' && `Erro na transmissão: ${errorMessage || 'Falha de conexão'}`}
        {status === 'ended' && 'Transmissão encerrada.'}
      </div>

      {/* Main HTML5 Canvas Element */}
      <canvas
        ref={canvasRef}
        data-testid="remote-canvas"
        data-rendered-frames={renderedFrameCount}
        tabIndex={0}
        onClick={handleCanvasClick}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onWheel={handleWheel}
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        className="max-w-full max-h-full object-contain cursor-crosshair shadow-2xl focus:outline-none"
      />

      {/* Visual Status Overlays */}
      {status === 'reconnecting' && (
        <div
          data-testid="status-reconnecting"
          className="absolute top-4 left-4 flex items-center gap-2 px-3 py-1.5 rounded-md bg-domus-surface border border-domus-border text-domus-accent shadow-lg animate-pulse"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-domus-accent" />
          <span className="text-xs font-semibold tracking-wide">Reconectando...</span>
        </div>
      )}

      {isReducedQuality && status === 'connected' && (
        <div
          data-testid="status-reduced-quality"
          className="absolute top-4 right-4 flex items-center gap-1.5 px-3 py-1 rounded bg-domus-paper border border-domus-border text-domus-accent text-xs font-medium"
        >
          <span>⚠ Qualidade Reduzida</span>
        </div>
      )}

      {status === 'error' && (
        <div
          data-testid="status-error"
          className="absolute inset-0 flex flex-col items-center justify-center bg-domus-bg/90 backdrop-blur-sm text-domus-ink"
        >
          <div className="p-6 rounded-lg bg-domus-surface border border-domus-danger/30 max-w-md text-center">
            <h3 className="text-lg font-bold text-red-400 mb-2">Erro de Transmissão</h3>
            <p className="text-sm text-domus-muted">{errorMessage || 'Não foi possível manter a conexão.'}</p>
          </div>
        </div>
      )}
    </div>
  )
}

export default RemoteCanvasViewer
