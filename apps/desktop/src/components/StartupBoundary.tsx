import { Component, useEffect, useState, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { hasNativeAgent } from '../services/agentPairing'
import { Alert } from './ui/alert'
import { Button } from './ui/button'

export function StartupBoundary({ children }: { children: ReactNode }) {
  const native = hasNativeAgent()
  const [status, setStatus] = useState<'pending' | 'ready' | 'blocked'>(native ? 'pending' : 'ready')
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!native || status !== 'pending') return
    let live = true; let pending = false; let finished = false
    let recheck = false
    let unlisten: UnlistenFn | undefined
    const poll = async () => {
      if (pending || finished) return; pending = true
      try {
        const result = await invoke<string>('get_startup_status')
        if (live) {
          if (result === 'ready') performance.mark('remotedesk:protection-ready')
          setStatus(result === 'ready' ? 'ready' : result === 'pending' ? 'pending' : 'blocked')
          finished = result !== 'pending'
        }
      } catch { if (live) { setStatus('blocked'); finished = true } }
      finally {
        pending = false
        if (live && recheck) { recheck = false; void poll() }
      }
    }
    void listen('remotedesk-startup-status', () => {
      if (pending) recheck = true
      else void poll()
    }).then(stop => { if (live) unlisten = stop; else stop() }).catch(() => {})
    void poll(); const timer = window.setInterval(() => void poll(), 500)
    const deadline = window.setTimeout(() => { if (live) setSlow(true) }, 3000)
    return () => { live = false; unlisten?.(); window.clearInterval(timer); window.clearTimeout(deadline) }
  }, [native, status])
  if (status === 'ready') return children
  return <main className="mx-auto max-w-2xl space-y-4 p-6" aria-busy={status === 'pending'}>
    <h1 className="text-xl font-semibold">Domus RemoteDesk</h1>
    {status === 'blocked' ? <Alert role="alert" variant="danger">Não foi possível confirmar a proteção local. O acesso está bloqueado. Preserve os arquivos do aplicativo e consulte o suporte técnico.</Alert>
      : <><p role="status">Preparando a proteção local e verificando registros de segurança…</p>{slow && <Alert variant="warning">A inicialização está demorando. O acesso permanece bloqueado. Informe ao suporte o último marcador [startup] exibido no terminal; não apague o armazenamento local.</Alert>}</>}
  </main>
}

export class StartupRenderBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  render() {
    return this.state.failed
      ? <main className="mx-auto max-w-2xl space-y-4 p-6">
          <Alert role="alert" variant="danger">A interface do RemoteDesk falhou ao carregar.</Alert>
          <Button type="button" onClick={() => window.location.reload()}>Recarregar interface</Button>
        </main>
      : this.props.children
  }
}
