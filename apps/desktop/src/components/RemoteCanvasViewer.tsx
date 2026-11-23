/**
 * RemoteCanvasViewer Component
 * High-performance HTML5 Canvas viewer for remote desktop streams.
 * Conforms to ORIGINAL_REQUEST.md R2, RELATORIO-TIME-v2 §4 Fase 3,
 * and 02-PADROES-ARQUITETURA.md §3 (Domus Design Tokens: #0F273F, #153350, #FFDE59).
 */

import React, { useEffect, useRef, useState, useTransition } from 'react'
import { TriangleAlert } from 'lucide-react'
import { cn } from '../lib/utils'
import { calculateCoordinateMapping } from '../hooks/useCoordinateMapper'
import { normalizeWheelDelta, createWheelAccumulator, type WheelAccumulator } from '../hooks/useWheelAccumulator'
import { createFpsHarness, type FpsHarness, type FpsSample } from '../hooks/useFpsHarness'
import {
  injectMouse,
  injectKeyboard,
  type KeyboardInputPayload,
  type MouseInputPayload,
} from '../services/tauriIpc'
import type { SessionInput } from '../services/nativeSession'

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
  scaleMode?: 'fit' | 'original'
  errorMessage?: string
  onMouseEvent?: (event: { kind: string; xNorm: number; yNorm: number }) => void
  onKeyboardEvent?: (event: KeyboardInputPayload) => void
  onSessionInput?: (event: SessionInput) => void
  onSessionBlur?: () => void
  enableIpcDispatch?: boolean
  className?: string
}

export const RemoteCanvasViewer: React.FC<RemoteCanvasViewerProps> = ({
  currentFrame,
  status,
  isReducedQuality = false,
  scaleMode = 'fit',
  errorMessage,
  onMouseEvent,
  onKeyboardEvent,
  onSessionInput,
  onSessionBlur,
  enableIpcDispatch = true,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [, startTransition] = useTransition()
  const [renderedFrameCount, setRenderedFrameCount] = useState<number>(0)
  const [fpsSample, setFpsSample] = useState<FpsSample | null>(null)
  const wheelAccRef = useRef<WheelAccumulator | null>(null)
  const fpsRef = useRef<FpsHarness | null>(null)
  if (!fpsRef.current) fpsRef.current = createFpsHarness()
  useEffect(() => { wheelAccRef.current = null }, [onSessionInput])
  const sessionMouse = (event: MouseInputPayload) => { if (status === 'connected') onSessionInput?.({ device: 'mouse', ...event }) }

  // Renderizar o frame atual no canvas
  useEffect(() => {
    if (!canvasRef.current) return
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const clear = () => ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (status !== 'connected' || !currentFrame) { clear(); return }
    const { width, height, data, format } = currentFrame
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > 8192 || height > 8192 || width * height > 4096 * 2160 || format !== 'jpeg' ||
      !data || data.length > 2_097_152 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) { clear(); return }
    let cancelled = false
    let img: HTMLImageElement | undefined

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
        img = new Image()
        const image = img
        img.onload = () => {
          if (cancelled) return
          if (image.naturalWidth !== width || image.naturalHeight !== height) { clear(); return }
          ctx.drawImage(image, 0, 0, width, height)
          startTransition(() => setRenderedFrameCount((prev) => prev + 1))
          fpsRef.current?.record(performance.now())
          const snapshot = fpsRef.current?.snapshot()
          if (snapshot && (snapshot.frames % 30 === 0 || snapshot.frames < 5)) setFpsSample(snapshot)
        }
        img.onerror = () => { if (!cancelled) clear() }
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

    return () => {
      cancelled = true
      if (img) { img.onload = null; img.onerror = null; img.src = '' }
    }
  }, [currentFrame, status])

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
    sessionMouse({ kind: 'move', x_norm: mapping.xNorm, y_norm: mapping.yNorm })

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
    sessionMouse({ kind: 'down', x_norm: mapping.xNorm, y_norm: mapping.yNorm, button })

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
    sessionMouse({ kind: 'up', x_norm: mapping.xNorm, y_norm: mapping.yNorm, button })

    if (enableIpcDispatch) {
      injectMouse({
        kind: 'up',
        x_norm: mapping.xNorm,
        y_norm: mapping.yNorm,
        button,
      }).catch(() => {})
    }
  }

  // Rolagem de Scroll do Mouse — delta normalizado (deltaMode) + acumulador
  // com flush por janela de 100ms para coalescer trackpads de alta frequência.
  const dispatchScroll = (
    xNorm: number,
    yNorm: number,
    acc: { deltaX: number; deltaY: number; events: number }
  ) => {
    onMouseEvent?.({ kind: 'scroll', xNorm, yNorm })
    sessionMouse({ kind: 'scroll', x_norm: xNorm, y_norm: yNorm, delta_x: Math.max(-100, Math.min(100, acc.deltaX)), delta_y: Math.max(-100, Math.min(100, acc.deltaY)) })
    if (enableIpcDispatch) {
      injectMouse({
        kind: 'scroll',
        x_norm: xNorm,
        y_norm: yNorm,
        delta_x: acc.deltaX,
        delta_y: acc.deltaY,
      }).catch(() => {})
    }
  }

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
    if (!mapping.insideViewport) return

    const norm = normalizeWheelDelta(
      { deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode },
      typeof window !== 'undefined' ? window.innerHeight : 800
    )
    if (!wheelAccRef.current) {
      wheelAccRef.current = createWheelAccumulator((acc) => {
        dispatchScroll(mapping.xNorm, mapping.yNorm, acc)
      })
    }
    wheelAccRef.current.push(norm.deltaX, norm.deltaY)
  }

  // Prevenir menu de contexto local no clique com botão direito
  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault()
  }

  // Entrada de Teclado
  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    // Tab stays local so keyboard users can always leave the viewer.
    if (e.key === 'Tab' || status !== 'connected') return
    if (onSessionInput) e.preventDefault()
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
    onSessionInput?.({ device: 'keyboard', ...payload })
    if (enableIpcDispatch) {
      injectKeyboard(payload).catch(() => {})
    }
  }

  const handleKeyUp = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === 'Tab' || status !== 'connected') return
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
    onSessionInput?.({ device: 'keyboard', ...payload })
    if (enableIpcDispatch) {
      injectKeyboard(payload).catch(() => {})
    }
  }

  return (
    <div
      role="region"
      aria-label="Transmissão Remota de Tela"
      className={cn(
        'relative flex w-full h-full bg-domus-bg select-none',
        scaleMode === 'original' ? 'overflow-auto items-start justify-start p-2' : 'overflow-hidden items-center justify-center',
        className
      )}
    >
      {/* Live accessibility announcements — cobre todos os 6 ViewerStates (idle incluído) */}
      <div
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="a11y-status-announcer"
        data-viewer-state={status}
      >
        {status === 'idle' && 'Aguardando início da transmissão remota.'}
        {status === 'connecting' && 'Conectando ao agente remoto...'}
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
        tabIndex={status === 'connected' && (enableIpcDispatch || onKeyboardEvent || onMouseEvent || onSessionInput) ? 0 : -1}
        aria-label="Tela remota; use Tab para sair"
        onClick={handleCanvasClick}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onWheel={handleWheel}
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
        onBlur={onSessionBlur}
        onMouseLeave={onSessionBlur}
        onKeyUp={handleKeyUp}
        className={cn(
          'cursor-crosshair shadow-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent',
          scaleMode === 'original' ? 'object-none shrink-0' : 'max-w-full max-h-full object-contain'
        )}
      />

      {/* FPS monitor — médias reais de frames recebidos, sem medição inventada */}
      {fpsSample && status === 'connected' && (
        <div
          role="status"
          aria-label="Métricas de quadros por segundo"
          data-testid="fps-monitor"
          data-avg-fps={fpsSample.avgFps.toFixed(1)}
          data-p95-ms={fpsSample.p95IntervalMs.toFixed(1)}
          data-jank-rate={fpsSample.jankRate.toFixed(3)}
          className="absolute bottom-2 right-2 rounded-md bg-domus-surface/90 px-2 py-1 font-mono text-[10px] text-domus-muted"
        >
          {fpsSample.avgFps.toFixed(1)} fps · p95 {fpsSample.p95IntervalMs.toFixed(1)}ms · jank {(fpsSample.jankRate * 100).toFixed(1)}%
        </div>
      )}

      {/* Visual Status Overlays */}
      {status === 'reconnecting' && (
        <div
          data-testid="status-reconnecting"
          className="absolute top-4 left-4 flex items-center gap-2 px-3 py-1.5 rounded-md bg-domus-surface border border-domus-border text-domus-accent shadow-lg motion-safe:animate-pulse motion-reduce:animate-none"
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
          <TriangleAlert className="size-3.5" aria-hidden="true" />
          <span>Qualidade Reduzida</span>
        </div>
      )}

      {status === 'error' && (
        <div
          data-testid="status-error"
          className="absolute inset-0 flex flex-col items-center justify-center bg-domus-bg/90 backdrop-blur-sm text-domus-ink"
        >
          <div className="p-6 rounded-lg bg-domus-surface border border-domus-danger/30 max-w-md text-center">
            <h3 className="text-lg font-bold text-domus-danger mb-2">Erro de Transmissão</h3>
            <p className="text-sm text-domus-muted">{errorMessage || 'Não foi possível manter a conexão.'}</p>
          </div>
        </div>
      )}
    </div>
  )
}

export default RemoteCanvasViewer
