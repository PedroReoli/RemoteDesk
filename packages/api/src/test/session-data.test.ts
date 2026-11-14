import { expect, it } from 'vitest'
import { validateSessionData, type DataValidationState } from '../services/session-data.js'

it('accepts ordered bounded JPEG fragments and rejects malformed or substituted frames', () => {
  const initial = { type: 'frame', seq: 0, frameId: 'f1', part: 0, parts: 2, displayId: 0, width: 20, height: 10, format: 'jpeg', timestamp: 1, data: '/9gB' }
  const last = { ...initial, seq: 1, part: 1, data: 'Av/Z' }
  const state: DataValidationState = {}
  expect(validateSessionData(initial, 'operator', 'CONTROL', {})).toBeNull()
  expect(validateSessionData({ ...initial, part: 1 }, 'agent', 'VIEW', {})).toBeNull()
  expect(validateSessionData({ ...initial, parts: 257 }, 'agent', 'VIEW', {})).toBeNull()
  expect(validateSessionData({ ...initial, data: 'AAAA' }, 'agent', 'VIEW', {})).toBeNull()
  expect(validateSessionData(initial, 'agent', 'VIEW', state)).toEqual(initial)
  expect(validateSessionData(initial, 'agent', 'VIEW', state)).toBeNull()
  expect(validateSessionData({ ...last, frameId: 'other' }, 'agent', 'VIEW', state)).toBeNull()
  expect(validateSessionData(last, 'agent', 'VIEW', state)).toEqual(last)
  expect(state.frame).toBeUndefined()
})

it('allows only bounded operator input with a CONTROL grant', () => {
  const mouse = { type: 'input', seq: 0, device: 'mouse', kind: 'move', x_norm: 0.1, y_norm: 0.9 }
  expect(validateSessionData(mouse, 'operator', 'VIEW', {})).toBeNull()
  expect(validateSessionData(mouse, 'agent', 'CONTROL', {})).toBeNull()
  expect(validateSessionData(mouse, 'operator', 'CONTROL', {})).toEqual(mouse)
  expect(validateSessionData({ ...mouse, x_norm: 1.01 }, 'operator', 'CONTROL', {})).toBeNull()
  expect(validateSessionData({ ...mouse, command: 'exec' }, 'operator', 'CONTROL', {})).toBeNull()
  const keyboard = { type: 'input', seq: 0, device: 'keyboard', kind: 'type', text: 'hello', ctrl: false }
  expect(validateSessionData(keyboard, 'operator', 'CONTROL', {})).toEqual(keyboard)
  expect(validateSessionData({ ...keyboard, text: 'x'.repeat(129) }, 'operator', 'CONTROL', {})).toBeNull()
})
