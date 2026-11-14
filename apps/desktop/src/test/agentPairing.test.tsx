import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { AgentPairing } from '../components/AgentPairing'
import { acceptAgentInvitation } from '../services/agentPairing'
import { sendCommand, requestScreenshot } from '../services/mcpClient'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
afterEach(() => { vi.resetAllMocks(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ })

it('rejects browser enrollment and remote commands without HTTP or IPC', async () => {
  const fetchMock = vi.fn()
  await expect(acceptAgentInvitation('https://example.test', 'device', 'invite', 'test', 'fingerprint')).rejects.toThrow('Windows')
  await expect(sendCommand('device', 'click', {}, fetchMock)).rejects.toThrow('bloqueados')
  await expect(requestScreenshot('device', fetchMock)).rejects.toThrow('bloqueada')
  expect(fetchMock).not.toHaveBeenCalled()
  expect(invoke).not.toHaveBeenCalled()
})

it('clears invitation token from the form before native enrollment and shows no token', async () => {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  const token = 'example-invitation-test-only'
  const rootElement = document.createElement('div')
  const root = createRoot(rootElement)
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === 'prepare_agent_identity') return { origin: 'https://example.test', deviceId: 'test-device', fingerprint: 'f'.repeat(64) }
    expect(command).toBe('accept_agent_invitation')
    expect((rootElement.querySelector('#pair-token') as HTMLInputElement).value).toBe('')
    return { deviceId: 'test-device', status: 'identity_verified_remote_access_blocked', expiresIn: 120, fingerprint: 'f'.repeat(64) }
  })
  try {
    await act(async () => root.render(<AgentPairing />))
    await act(async () => rootElement.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(invoke).not.toHaveBeenCalled()
    const device = rootElement.querySelector('#pair-device') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(device, 'test-device')
      device.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const prepare = Array.from(rootElement.querySelectorAll('button')).find((b) => b.textContent?.startsWith('Preparar'))!
    await act(async () => prepare.click())
    expect(rootElement.querySelector('[data-testid="local-fingerprint"]')?.textContent).toBe('f'.repeat(64))
    const input = rootElement.querySelector('#pair-token') as HTMLInputElement
    input.value = token
    await act(async () => (rootElement.querySelector('input[type="checkbox"]') as HTMLInputElement).click())
    await act(async () => rootElement.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(vi.mocked(invoke).mock.calls[1][1]).toMatchObject({ token, expectedFingerprint: 'f'.repeat(64) })
    expect(rootElement.textContent).toContain('Acesso remoto continua bloqueado')
    expect(rootElement.textContent).not.toContain(token)
    expect(input.type).toBe('password')
  } finally {
    await act(async () => root.unmount())
  }
})
