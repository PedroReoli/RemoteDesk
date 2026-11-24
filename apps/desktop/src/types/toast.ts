export type ToastKind = 'success' | 'error' | 'warning' | 'info' | 'loading'

export interface ToastInput {
  message: string
  kind?: ToastKind
  operationId?: string
  correlationId?: string
  detail?: string
}

export interface ToastItem extends ToastInput {
  id: string
  kind: ToastKind
  createdAt: number
}

export const TOAST_DURATION_MS: Record<ToastKind, number> = {
  success: 4000,
  info: 4000,
  warning: 6000,
  error: 0,
  loading: 0,
}

export const MAX_VISIBLE_TOASTS = 3
