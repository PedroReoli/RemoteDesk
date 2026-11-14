import { useCallback, useEffect, useRef, useState } from 'react'
import { getMcpState, sendCommand, type McpDeviceState } from '../services/mcpClient'

export type McpBridgeStatus = 'idle' | 'sending' | 'ready' | 'error'

export interface McpActionRecord {
  id: string
  command: string
  status: 'queued' | 'sent' | 'error'
  at: string
  commandId?: string
  error?: string
}

export function useMcpBridge(deviceId: string) {
  const [status, setStatus] = useState<McpBridgeStatus>('idle')
  const [remoteState, setRemoteState] = useState<McpDeviceState | null>(null)
  const [history, setHistory] = useState<McpActionRecord[]>([])
  const [error, setError] = useState<string | null>(null)
  const pollRef = useRef<number | null>(null)
  const currentDeviceRef = useRef(deviceId)
  currentDeviceRef.current = deviceId

  const pushHistory = useCallback((r: McpActionRecord) => {
    setHistory((prev) => [r, ...prev].slice(0, 50))
  }, [])

  const dispatch = useCallback(
    async (command: string, args: Record<string, unknown> = {}) => {
      const targetDevice = deviceId.trim()
      if (!targetDevice) {
        setError('Informe o ID do dispositivo para usar o MCP bridge.')
        return null
      }
      setStatus('sending')
      setError(null)
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      try {
        const res = await sendCommand(targetDevice, command, args)
        if (currentDeviceRef.current.trim() !== targetDevice) return null
        pushHistory({ id, command, status: 'sent', at: new Date().toISOString(), commandId: res.commandId })
        setStatus('ready')
        return res
      } catch (e) {
        if (currentDeviceRef.current.trim() !== targetDevice) return null
        const msg = e instanceof Error ? e.message : 'Falha ao enviar comando MCP'
        setError(msg)
        pushHistory({ id, command, status: 'error', at: new Date().toISOString(), error: msg })
        setStatus('error')
        return null
      }
    },
    [deviceId, pushHistory]
  )

  const refresh = useCallback(async () => {
    const targetDevice = deviceId.trim()
    if (!targetDevice) return
    try {
      const s = await getMcpState(targetDevice)
      if (currentDeviceRef.current.trim() !== targetDevice) return
      setRemoteState(s)
    } catch (e) {
      if (currentDeviceRef.current.trim() !== targetDevice) return
      setError(e instanceof Error ? e.message : 'Falha ao ler estado MCP')
    }
  }, [deviceId])

  useEffect(() => {
    setHistory([])
    setRemoteState(null)
    setError(null)
    setStatus('idle')
    if (!deviceId.trim()) return
    void refresh()
    if (pollRef.current) window.clearInterval(pollRef.current)
    pollRef.current = window.setInterval(() => void refresh(), 5000)
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current)
    }
  }, [deviceId, refresh])

  return { status, remoteState, history, error, dispatch, refresh }
}
