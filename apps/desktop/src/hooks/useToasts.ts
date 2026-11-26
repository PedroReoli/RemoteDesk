import { useCallback, useEffect, useState } from 'react'
import { createToast, enqueueToast, toastDeadline } from '../services/toastDispatcher'
import { MAX_VISIBLE_TOASTS, type ToastInput, type ToastItem } from '../types/toast'

export function useToasts() {
  const [queue, setQueue] = useState<ToastItem[]>([])
  const dismiss = useCallback((id: string) => {
    setQueue(current => current.filter(toast => toast.id !== id))
  }, [])

  const push = useCallback((input: ToastInput) => {
    const toast = createToast(input, Date.now, () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2))
    setQueue(current => enqueueToast(current, toast))
    return toast
  }, [])

  const deadline = queue.reduce((soonest, toast) => Math.min(soonest, toastDeadline(toast)), Infinity)
  useEffect(() => {
    if (!Number.isFinite(deadline)) return
    const timer = window.setTimeout(() => {
      const now = Date.now()
      setQueue(current => current.filter(toast => toastDeadline(toast) > now))
    }, Math.max(0, deadline - Date.now()))
    return () => window.clearTimeout(timer)
  }, [deadline])

  return {
    visible: queue.slice(0, MAX_VISIBLE_TOASTS),
    grouped: Math.max(0, queue.length - MAX_VISIBLE_TOASTS),
    push,
    dismiss,
  }
}
