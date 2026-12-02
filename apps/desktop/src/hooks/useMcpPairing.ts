import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { hasNativeAgent } from '../services/agentPairing'
import type { UiDiagnostic } from '../types/uiEvents'

type Status = 'off' | 'waiting' | 'paired'
type PairingConfig = { url: string; key: string }

export async function getPairingConfig() {
  const config = await invoke<PairingConfig | null>('mcp_local_config')
  if (!config) throw new Error('Inicie o servidor MCP primeiro.')
  return config
}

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

  async function copy(field?: keyof PairingConfig) {
    try {
      const config = await getPairingConfig()
      await navigator.clipboard.writeText(field ? config[field] : JSON.stringify(config))
      setFeedback(field === 'key' ? 'Chave copiada.' : field === 'url' ? 'Endereço copiado.' : 'Configuração privada copiada.')
      record('mcp_pairing', 'succeeded', { state: 'copied' })
    } catch {
      setFeedback('Não foi possível copiar a configuração. Confira se o servidor MCP está ativo.')
      record('mcp_pairing', 'failed', { state: 'copy' })
    }
  }

  async function exportFile(format: 'vs_code' | 'chat_gpt') {
    setBusy(true)
    setFeedback('')
    try {
      if (await invoke<boolean>('export_mcp_file', { format })) {
        setFeedback('Arquivo salvo na pasta escolhida.')
        record('mcp_pairing', 'succeeded', { state: 'exported', format })
      }
    } catch (error) {
      setFeedback(typeof error === 'string' ? error : 'Não foi possível exportar o arquivo.')
      record('mcp_pairing', 'failed', { state: 'export', format })
    } finally {
      setBusy(false)
    }
  }

  return { available, status, busy, feedback, change, copy, exportFile }
}
