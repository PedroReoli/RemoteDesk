/**
 * Coordinate Mapper Hook & Calculations
 * Normalizes operator mouse interactions on HTML5 Canvas to remote display coordinates (0.0 to 1.0).
 * Handles letterbox/pillarbox dead band detection, clamping, and High-DPI scaling.
 * Derived from RELATORIO-TIME-v2 §4 Fase 3 and 02-PADROES-ARQUITETURA.md §2.
 */

import { useCallback, useMemo } from 'react'

export interface ViewportConfig {
  canvasWidth: number
  canvasHeight: number
  remoteWidth: number
  remoteHeight: number
  devicePixelRatio?: number
}

export interface MapResult {
  xNorm: number
  yNorm: number
  insideViewport: boolean
  offsetX: number
  offsetY: number
  renderWidth: number
  renderHeight: number
}

/**
 * Pure function to calculate normalized coordinates within letterbox/pillarbox rendered bounds.
 */
export function calculateCoordinateMapping(
  clientX: number,
  clientY: number,
  config: ViewportConfig
): MapResult {
  const { canvasWidth, canvasHeight, remoteWidth, remoteHeight } = config

  if (canvasWidth <= 0 || canvasHeight <= 0 || remoteWidth <= 0 || remoteHeight <= 0) {
    return {
      xNorm: 0,
      yNorm: 0,
      insideViewport: false,
      offsetX: 0,
      offsetY: 0,
      renderWidth: 0,
      renderHeight: 0,
    }
  }

  const remoteAspect = remoteWidth / remoteHeight
  const canvasAspect = canvasWidth / canvasHeight

  let renderWidth = canvasWidth
  let renderHeight = canvasHeight
  let offsetX = 0
  let offsetY = 0

  if (canvasAspect > remoteAspect) {
    // Pillarbox: Canvas is wider than remote aspect ratio (black bars on left/right)
    renderHeight = canvasHeight
    renderWidth = canvasHeight * remoteAspect
    offsetX = (canvasWidth - renderWidth) / 2
    offsetY = 0
  } else if (canvasAspect < remoteAspect) {
    // Letterbox: Canvas is taller than remote aspect ratio (black bars on top/bottom)
    renderWidth = canvasWidth
    renderHeight = canvasWidth / remoteAspect
    offsetX = 0
    offsetY = (canvasHeight - renderHeight) / 2
  }

  const insideViewport =
    clientX >= offsetX &&
    clientX <= offsetX + renderWidth &&
    clientY >= offsetY &&
    clientY <= offsetY + renderHeight

  const rawXNorm = (clientX - offsetX) / renderWidth
  const rawYNorm = (clientY - offsetY) / renderHeight

  const xNorm = Math.max(0.0, Math.min(1.0, rawXNorm))
  const yNorm = Math.max(0.0, Math.min(1.0, rawYNorm))

  return {
    xNorm,
    yNorm,
    insideViewport,
    offsetX,
    offsetY,
    renderWidth,
    renderHeight,
  }
}

export interface UseCoordinateMapperOptions {
  canvasRef?: React.RefObject<HTMLCanvasElement | null>
  remoteWidth: number
  remoteHeight: number
  devicePixelRatio?: number
}

/**
 * React hook that binds canvas dimensions and remote stream resolution
 * to provide easy coordinate transformation for DOM mouse events.
 */
export function useCoordinateMapper(
  optionsOrWidth: UseCoordinateMapperOptions | number,
  optionalHeight?: number,
  optionalCanvasRef?: React.RefObject<HTMLCanvasElement | null>
) {
  const options = useMemo<UseCoordinateMapperOptions>(() => {
    if (typeof optionsOrWidth === 'object' && optionsOrWidth !== null) {
      return optionsOrWidth
    }
    return {
      remoteWidth: optionsOrWidth || 1920,
      remoteHeight: optionalHeight || 1080,
      canvasRef: optionalCanvasRef,
    }
  }, [optionsOrWidth, optionalHeight, optionalCanvasRef])

  const mapMouseEvent = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement> | MouseEvent): MapResult => {
      const canvas = options.canvasRef?.current
      if (!canvas) {
        return calculateCoordinateMapping(0, 0, {
          canvasWidth: 0,
          canvasHeight: 0,
          remoteWidth: options.remoteWidth,
          remoteHeight: options.remoteHeight,
        })
      }

      const rect = canvas.getBoundingClientRect()
      const clientX = e.clientX - rect.left
      const clientY = e.clientY - rect.top

      const canvasWidth = rect.width > 0 ? rect.width : canvas.width || 1920
      const canvasHeight = rect.height > 0 ? rect.height : canvas.height || 1080

      return calculateCoordinateMapping(clientX, clientY, {
        canvasWidth,
        canvasHeight,
        remoteWidth: options.remoteWidth,
        remoteHeight: options.remoteHeight,
        devicePixelRatio: options.devicePixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1),
      })
    },
    [options]
  )

  const mapPoint = useCallback(
    (clientX: number, clientY: number, customConfig?: Partial<ViewportConfig>): MapResult => {
      const canvas = options.canvasRef?.current
      const rect = canvas ? canvas.getBoundingClientRect() : null

      const canvasWidth =
        customConfig?.canvasWidth ??
        (rect && rect.width > 0 ? rect.width : canvas?.width ?? 1920)
      const canvasHeight =
        customConfig?.canvasHeight ??
        (rect && rect.height > 0 ? rect.height : canvas?.height ?? 1080)

      return calculateCoordinateMapping(clientX, clientY, {
        canvasWidth,
        canvasHeight,
        remoteWidth: customConfig?.remoteWidth ?? options.remoteWidth,
        remoteHeight: customConfig?.remoteHeight ?? options.remoteHeight,
        devicePixelRatio:
          customConfig?.devicePixelRatio ??
          options.devicePixelRatio ??
          (typeof window !== 'undefined' ? window.devicePixelRatio : 1),
      })
    },
    [options]
  )

  return {
    mapMouseEvent,
    mapPoint,
    calculateCoordinateMapping,
  }
}

export default useCoordinateMapper
