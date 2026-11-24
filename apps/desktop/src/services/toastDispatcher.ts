import type { ToastInput, ToastItem, ToastKind } from '../types/toast'
import { MAX_VISIBLE_TOASTS } from '../types/toast'

export interface ToastQueue {
  visible: ToastItem[]
  grouped: number
}

export function createToast(input: ToastInput, now: () => number, random: () => string): ToastItem {
  return {
    id: `toast_${random()}`,
    message: input.message,
    detail: input.detail,
    operationId: input.operationId,
    correlationId: input.correlationId,
    kind: input.kind || 'info',
    createdAt: now(),
  }
}

export function enqueueToast(state: ToastQueue, toast: ToastItem): ToastQueue {
  const rest = state.visible.filter(visible => !toast.operationId || visible.operationId !== toast.operationId)
  const candidates = [toast, ...rest]
  const visible = candidates.slice(0, MAX_VISIBLE_TOASTS)
  const grouped = state.grouped + Math.max(0, candidates.length - visible.length)
  return { visible, grouped }
}

export function dismissToast(state: ToastQueue, id: string): ToastQueue {
  return { visible: state.visible.filter(toast => toast.id !== id), grouped: state.grouped }
}

export function toastExpired(kind: ToastKind, createdAt: number, now: number): boolean {
  if (kind === 'error' || kind === 'loading') return false
  if (kind === 'warning') return now - createdAt >= 6000
  return now - createdAt >= 4000
}
