import { useEffect, useState } from 'react'
import { Copy, Minus, Square, X } from 'lucide-react'
import type { Window as TauriWindow } from '@tauri-apps/api/window'
import appIcon from '../../src-tauri/icons/128x128.png'

type TitleBarWindow = Pick<TauriWindow, 'isMaximized' | 'minimize' | 'toggleMaximize' | 'close' | 'startDragging'>

export function DesktopTitleBar({ windowHandle }: { windowHandle: TitleBarWindow }) {
  const [maximized, setMaximized] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    let request = 0
    let frame = 0
    const refresh = () => {
      const revision = ++request
      void windowHandle.isMaximized().then(value => {
        if (active && revision === request) setMaximized(value)
      }).catch(() => {})
    }
    const refreshAfterResize = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(refresh)
    }
    refresh()
    window.addEventListener('resize', refreshAfterResize)
    return () => {
      active = false
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', refreshAfterResize)
    }
  }, [windowHandle])

  async function operate(action: () => Promise<void>) {
    setError(false)
    try {
      await action()
    } catch {
      setError(true)
    }
  }

  return <header className="domus-titlebar" aria-label="Barra de título do RemoteDesk">
    <div className="domus-titlebar__label" onMouseDown={event => {
      if (event.button !== 0) return
      event.preventDefault()
      void operate(() => event.detail === 2 ? windowHandle.toggleMaximize() : windowHandle.startDragging())
    }}>
      <img src={appIcon} width={19} height={19} alt="" draggable={false} />
      <span>Domus RemoteDesk</span>
      {error && <span className="domus-titlebar__error" role="status">Ação da janela indisponível</span>}
    </div>
    <div className="domus-titlebar__controls" role="group" aria-label="Controles da janela">
      <button type="button" aria-label="Minimizar janela" title="Minimizar" onClick={() => void operate(() => windowHandle.minimize())}><Minus aria-hidden="true" /></button>
      <button type="button" aria-label={maximized ? 'Restaurar janela' : 'Maximizar janela'} title={maximized ? 'Restaurar' : 'Maximizar'} onClick={() => void operate(() => windowHandle.toggleMaximize())}>
        {maximized ? <Copy aria-hidden="true" /> : <Square aria-hidden="true" />}
      </button>
      <button type="button" aria-label="Fechar janela" title="Fechar" className="domus-titlebar__close" onClick={() => void operate(() => windowHandle.close())}><X aria-hidden="true" /></button>
    </div>
  </header>
}
