import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { hasNativeAgent } from '../services/agentPairing'
import type { UiDiagnostic } from '../types/uiEvents'

type Status = 'off' | 'waiting' | 'paired'
type PairingConfig = { url: string; key: string }
type TunnelStatus = { id: string; running: boolean }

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
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null)
  const [webUrl, setWebUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!available || busy) return
    let active = true
    let timer: number
    async function poll() {
      try {
        const [next, transport, url] = await Promise.all([
          invoke<Status>('mcp_local_status'),
          invoke<TunnelStatus | null>('mcp_tunnel_status').catch(() => null),
          invoke<string | null>('mcp_pc_web_url').catch(() => null),
        ])
        if (active) {
          setStatus(next)
          setTunnel(typeof transport?.id === 'string' ? transport : null)
          setWebUrl(typeof url === 'string' ? url : null)
        }
      } catch {
        if (active) {
          setStatus('off')
          setTunnel(null)
          setWebUrl(null)
        }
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
        setStatus(await invoke<Status>('mcp_pc_start'))
      } else {
        await invoke('mcp_local_stop')
        setStatus('off')
        setTunnel(null)
        setWebUrl(null)
      }
      record('mcp_pairing', 'succeeded', { state: enable ? 'started' : 'stopped' })
    } catch (error) {
      setFeedback(enable && typeof error === 'string' ? error : enable ? 'Não foi possível iniciar o servidor MCP.' : 'Não foi possível parar o servidor MCP. Feche a janela para encerrar.')
      record('mcp_pairing', 'failed', { state: enable ? 'start' : 'stop' })
    } finally {
      setBusy(false)
    }
  }

  async function connectTunnel(id: string, apiKey: string) {
    setBusy(true)
    setFeedback('')
    try {
      await invoke('mcp_tunnel_start', { id, apiKey })
      record('mcp_pairing', 'succeeded', { state: 'tunnel_started' })
      const [copied, opened] = await Promise.allSettled([
        Promise.resolve().then(() => navigator.clipboard.writeText(id.trim())),
        invoke('open_tunnel_page', { page: 'chat_gpt' }),
      ])
      setFeedback(opened.status === 'fulfilled'
        ? copied.status === 'fulfilled'
          ? 'ID copiado. No ChatGPT, selecione Túnel e cole o ID.'
          : 'ChatGPT aberto. O ID do túnel está disponível para copiar abaixo.'
        : 'Cliente iniciado. Abra o ChatGPT pelo botão abaixo para cadastrar o túnel.')
    } catch (error) {
      setFeedback(typeof error === 'string' ? error : 'Não foi possível iniciar o cliente do túnel.')
      record('mcp_pairing', 'failed', { state: 'tunnel_start' })
    } finally {
      setBusy(false)
    }
  }

  async function openTunnelPage(page: 'chat_gpt' | 'platform') {
    try {
      await invoke('open_tunnel_page', { page })
    } catch {
      setFeedback('Não foi possível abrir o navegador padrão.')
    }
  }

  async function copyWebUrl() {
    if (!webUrl) return
    try {
      await navigator.clipboard.writeText(webUrl)
      setFeedback('URL HTTPS copiada. Em Plugins, escolha URL do servidor e OAuth.')
    } catch {
      setFeedback('Não foi possível copiar. Selecione a URL HTTPS exibida.')
    }
  }

  async function copyTunnelId() {
    if (!tunnel?.running) return
    try {
      await navigator.clipboard.writeText(tunnel.id)
      setFeedback('ID do túnel copiado para colar no ChatGPT.')
    } catch {
      setFeedback('Não foi possível copiar o ID. Selecione e copie o texto exibido.')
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

  return { available, status, busy, feedback, change, copy, exportFile, tunnel, webUrl, copyWebUrl, connectTunnel, copyTunnelId, openTunnelPage }
}
