import { useCallback, useEffect, useRef, useState } from 'react'
import { enqueueToast, toastExpired } from '../services/toastDispatcher'
import type { ToastInput, ToastItem } from '../types/toast'
import { TOAST_DURATION_MS } from '../types/toast'

export function useToasts() {
  const [visible, setVisible] = useState<ToastItem[]>([])
  const [grouped, setGrouped] = useState(0)
  const timers = useRef<number[]>([])

  useEffect(() => () => timers.current.forEach(timer => window.clearTimeout(timer)), [])

  const dismiss = useCallback((id: string) => {
    setVisible(current => current.filter(toast => toast.id !== id))
  }, [])

  const push = useCallback((input: ToastInput) => {
    const toast: ToastItem = {
      id: `toast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      message: input.message,
      detail: input.detail,
      operationId: input.operationId,
      correlationId: input.correlationId,
      kind: input.kind || 'info',
      createdAt: Date.now(),
    }
    setVisible(current => {
      const next = enqueueToast({ visible: current, grouped }, toast)
      setGrouped(next.grouped)
      return next.visible
    })
    const duration = TOAST_DURATION_MS[toast.kind]
    if (duration > 0) {
      timers.current.push(window.setTimeout(() => dismiss(toast.id), duration))
    }
    return toast
  }, [dismiss, grouped])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now()
      setVisible(current => current.filter(toast => !toastExpired(toast.kind, toast.createdAt, now)))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  return { visible, grouped, push, dismiss }
}
