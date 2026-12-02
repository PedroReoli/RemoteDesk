import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { hasNativeAgent } from '../services/agentPairing'
import type { UiDiagnostic } from '../types/uiEvents'

type Status = 'off' | 'waiting' | 'paired'

export function useMcpPairing(record: UiDiagnostic) {
  const available = hasNativeAgent()
  const [status, setStatus] = useState<Status>('off')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    if (!available || busy) return
    let active = true
    let timer: number
    async function poll() {
      try {
        const next = await invoke<Status>('mcp_local_status')
        if (active) setStatus(next)
      } catch {
        if (active) setStatus('off')
      } finally {
        if (active) timer = window.setTimeout(() => void poll(), 1000)
      }
    }
    void poll()
    return () => { active = false; window.clearTimeout(timer) }
  }, [available, busy])

  useEffect(() => {
    if (status === 'paired') record('mcp_pairing', 'succeeded', { state: 'paired' })
  }, [status, record])

  async function change(enable: boolean) {
    setBusy(true)
    setFeedback('')
    try {
      if (enable) {
        setStatus(await invoke<Status>('mcp_local_start'))
      } else {
        await invoke('mcp_local_stop')
        setStatus('off')
      }
      record('mcp_pairing', 'succeeded', { state: enable ? 'started' : 'stopped' })
    } catch {
      setFeedback(enable ? 'Não foi possível iniciar o servidor MCP.' : 'Não foi possível parar o servidor MCP. Feche a janela para encerrar.')
      record('mcp_pairing', 'failed', { state: enable ? 'start' : 'stop' })
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    try {
      const config = await invoke<{ url: string; key: string } | null>('mcp_local_config')
      if (!config) throw new Error()
      await navigator.clipboard.writeText(JSON.stringify(config))
      setFeedback('Configuração privada copiada.')
      record('mcp_pairing', 'succeeded', { state: 'copied' })
    } catch {
      setFeedback('Não foi possível copiar a configuração. Confira se o servidor MCP está ativo.')
      record('mcp_pairing', 'failed', { state: 'copy' })
    }
  }

  return { available, status, busy, feedback, change, copy }
}
