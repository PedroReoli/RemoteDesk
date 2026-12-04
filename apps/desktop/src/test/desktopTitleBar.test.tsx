import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { DesktopTitleBar } from '../components/DesktopTitleBar'

it('routes window actions through Tauri and tracks the maximize label', async () => {
  let maximized = false
  const windowHandle = {
    isMaximized: vi.fn(async () => maximized),
    minimize: vi.fn(async () => {}),
    startDragging: vi.fn(async () => {}),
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
    const title = container.querySelector('.domus-titlebar__label span')!
    await act(async () => title.dispatchEvent(new MouseEvent('mousedown', { button: 2, bubbles: true })))
    expect(windowHandle.startDragging).not.toHaveBeenCalled()
    await act(async () => title.dispatchEvent(new MouseEvent('mousedown', { button: 0, detail: 1, bubbles: true })))
    expect(windowHandle.startDragging).toHaveBeenCalledOnce()
    await act(async () => title.dispatchEvent(new MouseEvent('mousedown', { button: 0, detail: 2, bubbles: true })))
    await vi.waitFor(() => expect(container.querySelector('[aria-label="Restaurar janela"]')).not.toBeNull())
    await click('Minimizar janela')
    await click('Restaurar janela')
    await vi.waitFor(() => expect(container.querySelector('[aria-label="Maximizar janela"]')).not.toBeNull())
    await click('Maximizar janela')
    await click('Fechar janela')
    expect(windowHandle.minimize).toHaveBeenCalledOnce()
    expect(windowHandle.toggleMaximize).toHaveBeenCalledTimes(3)
    expect(windowHandle.startDragging).toHaveBeenCalledOnce()
    expect(windowHandle.close).toHaveBeenCalledOnce()
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
