import { describe, expect, it, vi } from 'vitest'
import { createCorrelationId, redact, redactDetail, UiEventLog } from '../services/uiEventLog'
import { createToast, dismissToast, enqueueToast, toastExpired } from '../services/toastDispatcher'
import { resolveSidebarLayout } from '../types/layout'
import { TUTORIAL_STEPS } from '../types/tutorial'

describe('logs de interface', () => {
  it('redaciona segredos e correlaciona eventos sem vazar tokens', () => {
    const log = new UiEventLog('test', () => 1_700_000_000_000, () => 'fixed')
    const correlationId = createCorrelationId(() => 'abc')
    const event = log.append({
      correlationId,
      screen: 'provide',
      action: 'code_generate',
      outcome: 'succeeded',
      startedAt: 1_699_999_999_800,
      detail: { token: 'jwt.segredo', message: 'Bearer jwt.segredo', pairId: 'pair-1' },
    })
    expect(event.correlationId).toBe('corr_abc')
    expect(event.durationMs).toBe(200)
    expect(event.version).toBe('test')
    expect(event.detail).toEqual({ token: '[REDACTED]', message: '[REDACTED]', pairId: 'pair-1' })
    expect(JSON.stringify(log.list())).not.toContain('jwt.segredo')
    expect(redact('password=hunter2')).toBe('[REDACTED]')
    expect(redactDetail({ email: 'user@example.com' })).toEqual({ email: '[REDACTED]' })
  })
})

describe('toasts', () => {
  const now = () => 100
  let sequence = 0
  const random = () => String(++sequence)
  it('agrupa no máximo três avisos e mantém erros visíveis', () => {
    sequence = 0
    let state = { visible: [] as ReturnType<typeof createToast>[], grouped: 0 }
    state = enqueueToast(state, createToast({ message: 'a', kind: 'info' }, now, random))
    state = enqueueToast(state, createToast({ message: 'b', kind: 'error' }, now, random))
    state = enqueueToast(state, createToast({ message: 'c', kind: 'warning' }, now, random))
    state = enqueueToast(state, createToast({ message: 'd', kind: 'success' }, now, random))
    expect(state.visible).toHaveLength(3)
    expect(state.grouped).toBe(1)
    expect(state.visible[0].message).toBe('d')
    state = dismissToast(state, state.visible[1].id)
    expect(state.visible).toHaveLength(2)
    expect(toastExpired('error', 0, 100_000)).toBe(false)
    expect(toastExpired('loading', 0, 100_000)).toBe(false)
    expect(toastExpired('warning', 0, 6000)).toBe(true)
    expect(toastExpired('success', 0, 4000)).toBe(true)
    expect(vi.isMockFunction(now)).toBe(false)
  })
})

describe('layout e tutorial', () => {
  it('esconde sidebar contextual abaixo do breakpoint', () => {
    expect(resolveSidebarLayout(1023, true).contextOpen).toBe(false)
    expect(resolveSidebarLayout(1024, true).contextOpen).toBe(true)
    expect(TUTORIAL_STEPS).toHaveLength(7)
    expect(new Set(TUTORIAL_STEPS.map(step => step.target)).size).toBe(7)
  })
})
