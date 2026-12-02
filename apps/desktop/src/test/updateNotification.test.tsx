import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { UpdateNotification } from '../components/UpdateNotification'
import { checkAppUpdate, installAppUpdate, type UpdateCheckResult } from '../services/updateService'

vi.mock('../services/updateService', () => ({ checkAppUpdate: vi.fn(), installAppUpdate: vi.fn() }))

function pendingCheck() {
  let resolve: (value: UpdateCheckResult) => void = () => {}
  const promise = new Promise<UpdateCheckResult>(complete => { resolve = complete })
  return { promise, resolve }
}

it('announces only the current manual check and distinguishes failure from no available update', async () => {
  const element = document.createElement('div')
  const root = createRoot(element)
  const render = (manualTrigger: number) => act(async () => {
    root.render(<UpdateNotification apiUrl="https://updates.example.invalid" currentVersion="0.1.1" manualTrigger={manualTrigger} showManualFeedback />)
  })
  const current: UpdateCheckResult = {
    currentVersion: '0.1.1', latestVersion: '0.1.1', updateAvailable: false, downloadUrl: 'https://updates.example.invalid/download',
  }
  const previous = pendingCheck()
  const latest = pendingCheck()
  vi.mocked(checkAppUpdate).mockRejectedValueOnce(new Error('background failure'))
    .mockReturnValueOnce(previous.promise)
    .mockRejectedValueOnce(new Error('manual failure'))
    .mockReturnValueOnce(latest.promise)

  try {
    await render(0)
    expect(element.textContent).toBe('')
    await render(1)
    expect(element.querySelector('[role="status"]')?.textContent).toContain('Verificando atualizações')
    await render(2)
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Não foi possível verificar atualizações')
    await act(async () => previous.resolve({ ...current, latestVersion: '0.1.2', updateAvailable: true }))
    expect(element.querySelector('[aria-label="Aviso de atualização"]')).toBeNull()
    await render(3)
    await act(async () => latest.resolve(current))
    expect(element.querySelector('[role="status"]')?.textContent).toContain('não informou uma versão mais recente')
    const digest = 'a'.repeat(64)
    vi.mocked(checkAppUpdate).mockResolvedValueOnce({ ...current, latestVersion: '0.1.2', updateAvailable: true, sha256: digest })
    await render(4)
    expect(element.querySelector('a')?.getAttribute('href')).toBe(current.downloadUrl)
    expect(element.querySelector('code')?.textContent).toBe(digest)
    expect(element.querySelector('button')?.getAttribute('aria-label')).toBe('Lembrar mais tarde')
  } finally {
    await act(async () => root.unmount())
    vi.resetAllMocks()
  }
})

it('installs the selected signed release only after clicking Atualizar agora', async () => {
  vi.mocked(checkAppUpdate).mockResolvedValueOnce({
    currentVersion: '0.1.9', latestVersion: '0.1.10', updateAvailable: true, canInstall: true,
    downloadUrl: 'https://desk.reolicodeapi.com/download',
  })
  vi.mocked(installAppUpdate).mockRejectedValueOnce('A assinatura do instalador não pôde ser verificada.')
  const element = document.createElement('div')
  const root = createRoot(element)
  try {
    await act(async () =>
      root.render(<UpdateNotification apiUrl="https://desk.reolicodeapi.com" currentVersion="0.1.9" />))
    expect(installAppUpdate).not.toHaveBeenCalled()
    const install = [...element.querySelectorAll('button')].find(button => button.textContent === 'Atualizar agora')
    expect(install).toBeDefined()
    await act(async () => install!.click())
    expect(installAppUpdate).toHaveBeenCalledWith('0.1.10')
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('assinatura')
  } finally {
    await act(async () => root.unmount())
    vi.resetAllMocks()
  }
})
