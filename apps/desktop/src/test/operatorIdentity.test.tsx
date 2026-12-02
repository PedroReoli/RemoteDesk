import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { OperatorIdentity } from '../components/OperatorIdentity'
import { registerOperatorIdentity } from '../services/operatorIdentity'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
afterEach(() => { vi.resetAllMocks(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ })

it('does not register an operator identity in a browser', async () => {
  await expect(registerOperatorIdentity('https://api.invalid', 'test@example.invalid', 'example-only', 0)).rejects.toThrow('Windows')
  expect(invoke).not.toHaveBeenCalled()
})

it('clears password before native registration and restores persistent revoke-pending status after a failed request', async () => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  const element = document.createElement('div'), root = createRoot(element)
  const state = { origin: 'https://api.invalid', userId: 'account-test', version: 1, fingerprint: 'f'.repeat(64), status: 'REGISTERED' }
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    expect((element.querySelector('#operator-password') as HTMLInputElement).value).toBe('')
    if (command === 'register_operator_identity') {
      expect(args).toMatchObject({ expectedVersion: 0, password: 'example-password-only' })
      return state
    }
    if (command === 'revoke_operator_identity') throw 'Revogação não confirmada.'
    if (command === 'operator_identity_status') return { ...state, status: 'REVOKE_PENDING' }
    throw new Error('Unexpected command')
  })
  try {
    await act(async () => root.render(<OperatorIdentity />))
    ;(element.querySelector('#operator-password') as HTMLInputElement).value = 'example-password-only'
    await act(async () => (element.querySelector('input[type="checkbox"]') as HTMLInputElement).click())
    await act(async () => element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(element.textContent).toContain('Ativa')
    expect(element.textContent).not.toContain('REGISTERED')
    expect((element.querySelector('#operator-account') as HTMLInputElement).value).toBe('account-test')
    expect((element.querySelector('#operator-version') as HTMLInputElement).value).toBe('1')
    expect(element.textContent).not.toContain('example-password-only')
    ;(element.querySelector('#operator-password') as HTMLInputElement).value = 'example-password-only'
    await act(async () => (element.querySelector('input[type="checkbox"]') as HTMLInputElement).click())
    // Fill email for the explicit revoke button.
    const input = element.querySelector('#operator-email') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'test@example.invalid')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    // Changing account details requires confirmation again.
    await act(async () => (element.querySelector('input[type="checkbox"]') as HTMLInputElement).click())
    await act(async () => Array.from(element.querySelectorAll('button')).find(b => b.textContent?.startsWith('Bloquear localmente'))!.click())
    for (const label of ['Continuar', 'Confirmar ação']) {
      const button = Array.from(element.querySelectorAll('button')).find(item => item.textContent === label)!
      await act(async () => button.click())
    }
    expect(element.textContent).toContain('Revogação pendente')
    expect(element.textContent).not.toContain('REVOKE_PENDING')
    expect(element.textContent).toContain('Revogação não confirmada')
    expect(element.textContent).not.toContain('example-password-only')
  } finally { await act(async () => root.unmount()) }
})
