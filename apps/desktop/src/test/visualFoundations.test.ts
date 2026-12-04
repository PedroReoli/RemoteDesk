import { describe, expect, it } from 'vitest'
import { redact, redactDetail, UiEventLog, UI_LOG_VERSION } from '../services/uiEventLog'
import { TUTORIAL_STEPS } from '../types/tutorial'
import type { UiAction, UiOutcome, UiScreen } from '../types/uiEvents'

const actions: UiAction[] = [
  'open_app', 'navigate', 'tutorial_start', 'tutorial_step', 'tutorial_skip', 'tutorial_restart',
  'tutorial_finish', 'code_generate', 'code_paste', 'request_send', 'approve', 'deny', 'expire',
  'relay_start', 'relay_stop', 'cipher_confirm', 'permission_revoke', 'api_error', 'ipc_error',
  'toast_show', 'toast_dismiss',
]
const outcomes: UiOutcome[] = ['started', 'succeeded', 'failed', 'cancelled', 'expired']
const screens: UiScreen[] = ['app', 'receive', 'provide', 'connections', 'history', 'settings', 'advanced']

describe('visual foundations', () => {
  it('keeps eight required fields, version and redaction in every event', () => {
    const log = new UiEventLog(UI_LOG_VERSION, () => 0, () => 'fixed')
    const event = log.append({
      screen: 'receive',
      action: 'toast_show',
      outcome: 'succeeded',
      detail: { password: 'hunter2', message: 'token=abc', safe: 'ok' },
    })
    expect(Object.keys(event).sort()).toEqual([
      'action', 'correlationId', 'detail', 'durationMs', 'eventId', 'outcome', 'screen', 'timestamp', 'version',
    ].sort())
    expect(event.version).toBe('visual-02')
    expect(event.detail?.password).toBe('[REDACTED]')
    expect(event.detail?.message).toBe('[REDACTED]')
    expect(event.detail?.safe).toBe('ok')
  })

  it('supports every required action, outcome and screen', () => {
    const log = new UiEventLog(UI_LOG_VERSION, () => 0, () => 'fixed')
    for (let index = 0; index < actions.length; index += 1) {
      const event = log.append({ screen: screens[index % screens.length], action: actions[index], outcome: outcomes[index % outcomes.length] })
      expect(event.action).toBe(actions[index])
      expect(event.version).toBe(UI_LOG_VERSION)
    }
    expect(log.list()).toHaveLength(actions.length)
  })

  it('keeps seven tutorial steps anchored to real controls', () => {
    expect(TUTORIAL_STEPS).toHaveLength(7)
    expect(TUTORIAL_STEPS[0].target.split(', ')).toEqual(['.domus-connection-switch', '#connection-home'])
    expect(TUTORIAL_STEPS[6].target).toBe('#tutorial-trigger')
    expect(TUTORIAL_STEPS.slice(1).map(step => step.target.split(', ')[0].slice(1))).toEqual([
      'tutorial-code', 'tutorial-review-request', 'tutorial-session',
      'context-toggle', 'session-stop', 'tutorial-trigger',
    ])
    expect(TUTORIAL_STEPS.find(step => step.id === 'decision')?.target).toContain('#connection-requests')
  })

  it('redacts all sensitive fields and complete email addresses', () => {
    expect(redact('password=hunter2')).toBe('[REDACTED]')
    expect(redact('user@example.com')).toBe('[REDACTED]')
    expect(redactDetail({ accessToken: 'secret', jwt: 'x', authorization: 'Bearer y', code: 123456, safe: 'ok' })).toMatchObject({
      accessToken: '[REDACTED]', jwt: '[REDACTED]', authorization: '[REDACTED]', code: '[REDACTED]', safe: 'ok',
    })
  })
})
