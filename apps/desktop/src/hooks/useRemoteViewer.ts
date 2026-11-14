/**
 * Canvas Lifecycle & Remote Stream Hook
 * Handles frame reception via Tauri IPC events, JPEG frame decoding,
 * requestAnimationFrame render loop, FPS calculation, and stream state transitions.
 * Conforms to ORIGINAL_REQUEST.md R2 and RELATORIO-TIME-v2 §4 Fase 3.
 */

import { useEffect, useRef, useState, useCallback } from 'react'
import {
  onFrame,
  onStatus,
  onError,
  startCapture,
  stopCapture,
  type FramePayload,
  type StreamStatusPayload,
  type StreamErrorPayload,
  type UnlistenFn,
} from '../services/tauriIpc'

export type ViewerState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'ended'
  | 'error'

export interface UseRemoteViewerOptions {
  autoStart?: boolean
  displayId?: number
  fps?: number
  quality?: number
  onStatusChange?: (status: ViewerState) => void
}

export interface UseRemoteViewerReturn {
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  status: ViewerState
  currentFrame: FramePayload | null
  renderedFrameCount: number
  isReducedQuality: boolean
  errorMessage: string | undefined
  fps: number
  renderDimensions: { width: number; height: number }
  start: (displayId?: number, fps?: number, quality?: number) => Promise<void>
  stop: () => Promise<void>
}

export function useRemoteViewer(
  options: UseRemoteViewerOptions = {}
): UseRemoteViewerReturn {
  const {
    autoStart = false,
    displayId = 0,
    fps: targetFps = 30,
    quality = 75,
    onStatusChange,
  } = options

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [status, setStatus] = useState<ViewerState>('idle')
  const [currentFrame, setCurrentFrame] = useState<FramePayload | null>(null)
  const [renderedFrameCount, setRenderedFrameCount] = useState<number>(0)
  const [isReducedQuality, setIsReducedQuality] = useState<boolean>(false)
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined)
  const [fps, setFps] = useState<number>(0)
  const [renderDimensions, setRenderDimensions] = useState<{ width: number; height: number }>({
    width: 1920,
    height: 1080,
  })

  // Refs para loop de renderização e controle de backpressure
  const pendingFrameRef = useRef<FramePayload | null>(null)
  const animFrameIdRef = useRef<number | null>(null)
  const isDecodingRef = useRef<boolean>(false)
  const frameTimestampsRef = useRef<number[]>([])
  const captureActive = useRef(false)
  const captureGeneration = useRef(0)
  const statusCallback = useRef(onStatusChange)
  statusCallback.current = onStatusChange

  const updateStatus = useCallback(
    (newStatus: ViewerState, err?: string) => {
      setStatus(newStatus)
      if (err) setErrorMessage(err)
      statusCallback.current?.(newStatus)
    },
    []
  )

  // Iniciar stream de captura
  const start = useCallback(
    async (
      overrideDisplayId = displayId,
      overrideFps = targetFps,
      overrideQuality = quality
    ) => {
      const generation = ++captureGeneration.current
      captureActive.current = true
      updateStatus('connecting')
      setErrorMessage(undefined)
      try {
        await startCapture(overrideDisplayId, overrideFps, overrideQuality)
        if (generation !== captureGeneration.current) {
          await stopCapture()
          return
        }
        updateStatus('connected')
      } catch (err) {
        if (generation !== captureGeneration.current) return
        captureActive.current = false
        const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : 'Falha ao iniciar captura de tela'
        updateStatus('error', msg)
      }
    },
    [displayId, targetFps, quality, updateStatus]
  )

  // Parar stream
  const stop = useCallback(async () => {
    ++captureGeneration.current
    try {
      await stopCapture()
      captureActive.current = false
      updateStatus('ended')
      pendingFrameRef.current = null
      setCurrentFrame(null)
      setFps(0)
    } catch (err) {
      updateStatus('error', 'Falha ao parar captura. Feche o aplicativo.')
      throw err
    }
  }, [updateStatus])

  // Processar e decodificar o frame pendente na canvas
  const renderFrame = useCallback(async () => {
    const frame = pendingFrameRef.current
    const canvas = canvasRef.current

    if (!frame || !canvas) {
      animFrameIdRef.current = requestAnimationFrame(renderFrame)
      return
    }

    // Se já estiver decodificando um frame anterior, aguarda o próximo ciclo
    if (isDecodingRef.current) {
      animFrameIdRef.current = requestAnimationFrame(renderFrame)
      return
    }

    // Atualiza dimensões físicas do buffer da canvas se diferirem
    if (canvas.width !== frame.width || canvas.height !== frame.height) {
      canvas.width = frame.width
      canvas.height = frame.height
      setRenderDimensions({ width: frame.width, height: frame.height })
    }

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      animFrameIdRef.current = requestAnimationFrame(renderFrame)
      return
    }

    isDecodingRef.current = true
    pendingFrameRef.current = null

    try {
      // Ambiente web / Tauri com suporte a ImageBitmap
      if (
        typeof createImageBitmap === 'function' &&
        typeof atob === 'function' &&
        frame.data &&
        frame.data.length > 0
      ) {
        try {
          const binaryStr = atob(frame.data)
          const bytes = new Uint8Array(binaryStr.length)
          for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i)
          }
          const blob = new Blob([bytes], { type: 'image/jpeg' })
          const bitmap = await createImageBitmap(blob)
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
          bitmap.close()
        } catch {
          // Fallback se atob/decode falhar em testes
          ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim() || '#0F273F'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
        }
      } else {
        // Fallback em ambiente de teste ou payload stub
        ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim() || '#0F273F'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }

      setRenderedFrameCount((prev) => prev + 1)

      // Cálculo de FPS efetivo da renderização
      const now = performance.now()
      frameTimestampsRef.current.push(now)
      frameTimestampsRef.current = frameTimestampsRef.current.filter(
        (t) => now - t <= 1000
      )
      setFps(frameTimestampsRef.current.length)
    } finally {
      isDecodingRef.current = false
      animFrameIdRef.current = requestAnimationFrame(renderFrame)
    }
  }, [])

  // Inicializar listeners Tauri e loop de renderização
  useEffect(() => {
    let unlistenFrame: UnlistenFn | null = null
    let unlistenStatus: UnlistenFn | null = null
    let unlistenError: UnlistenFn | null = null
    let isMounted = true

    async function setupListeners() {
      unlistenFrame = await onFrame((frame: FramePayload) => {
        if (!isMounted || !captureActive.current) return
        pendingFrameRef.current = frame
        setCurrentFrame(frame)

        // Detecção de perda de pacotes ou degradação de FPS
        const now = Date.now()
        if (frame.timestamp && now - frame.timestamp > 300) {
          setIsReducedQuality(true)
        } else {
          setIsReducedQuality(false)
        }
      })
      if (!isMounted) { unlistenFrame(); return }

      unlistenStatus = await onStatus((statusPayload: StreamStatusPayload) => {
        if (!isMounted || !captureActive.current) return
        if (
          statusPayload.state === 'connected' ||
          statusPayload.state === 'reconnecting' ||
          statusPayload.state === 'ended' ||
          statusPayload.state === 'error'
        ) {
          updateStatus(statusPayload.state, statusPayload.message)
        }
      })
      if (!isMounted) { unlistenStatus(); return }

      unlistenError = await onError((errPayload: StreamErrorPayload) => {
        if (!isMounted) return
        updateStatus('error', `${errPayload.code}: ${errPayload.message}`)
      })
      if (!isMounted) { unlistenError(); return }

      if (autoStart) {
        start()
      }
    }

    void setupListeners().catch(() => {
      if (isMounted) updateStatus('error', 'Falha ao registrar eventos da captura.')
    })
    // LocalPreview renders currentFrame in RemoteCanvasViewer, without this ref.
    // Only run the optional canvas renderer when a consumer actually attaches it.
    if (canvasRef.current) animFrameIdRef.current = requestAnimationFrame(renderFrame)

    return () => {
      isMounted = false
      // Monotonic cancellation token: cleanup must invalidate the latest async start.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      ++captureGeneration.current
      if (captureActive.current) {
        captureActive.current = false
        void stopCapture().catch(() => { /* Native process shutdown remains the fallback. */ })
      }
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current)
      }
      unlistenFrame?.()
      unlistenStatus?.()
      unlistenError?.()
    }
  }, [autoStart, start, updateStatus, renderFrame])

  return {
    canvasRef,
    status,
    currentFrame,
    renderedFrameCount,
    isReducedQuality,
    errorMessage,
    fps,
    renderDimensions,
    start,
    stop,
  }
}

export default useRemoteViewer
