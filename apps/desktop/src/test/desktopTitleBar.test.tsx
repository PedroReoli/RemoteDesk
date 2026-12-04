import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { DesktopTitleBar } from '../components/DesktopTitleBar'

it('routes window actions through Tauri and tracks the maximize label', async () => {
  let maximized = false
  const windowHandle = {
    isMaximized: vi.fn(async () => maximized),
    minimize: vi.fn(async () => {}),
    toggleMaximize: vi.fn(async () => {
      maximized = !maximized
      window.dispatchEvent(new Event('resize'))
    }),
    close: vi.fn(async () => {}),
  }
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const click = async (label: string) => {
    const button = container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)
    expect(button).not.toBeNull()
    await act(async () => button?.click())
  }
  try {
    await act(async () => root.render(<DesktopTitleBar windowHandle={windowHandle} />))
    expect(container.querySelector('[data-tauri-drag-region]')).not.toBeNull()
    await click('Minimizar janela')
    await click('Maximizar janela')
    await click('Restaurar janela')
    await click('Fechar janela')
    expect(windowHandle.minimize).toHaveBeenCalledOnce()
    expect(windowHandle.toggleMaximize).toHaveBeenCalledTimes(2)
    expect(windowHandle.close).toHaveBeenCalledOnce()
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
