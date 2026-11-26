import { TOAST_DURATION_MS, type ToastInput, type ToastItem } from '../types/toast'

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

export function enqueueToast(queue: ToastItem[], toast: ToastItem): ToastItem[] {
  return [toast, ...queue.filter(item => !toast.operationId || item.operationId !== toast.operationId)]
}

export function toastDeadline(toast: ToastItem): number {
  const duration = TOAST_DURATION_MS[toast.kind]
  return duration > 0 ? toast.createdAt + duration : Infinity
}
