import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { hasNativeAgent } from '../services/agentPairing'
import { readAgentPreferences, writeAgentPreferences } from '../services/agentPreferences'
import type { UiDiagnostic } from '../types/uiEvents'

const AURA_PREFS_KEY = 'domus.aura.settings.v1'

export interface AuraSettings {
  enabled: boolean
  colorHex: string
  thicknessPx: number
  opacity: number
  animation: boolean
  showControlBar: boolean
  barPosition: string
  cursorIndicator: boolean
  showInRecordings: boolean
  humanPriorityMode: boolean
  priorityPolicy: 'human_priority' | 'shared' | 'exclusive_temp'
  excludedMonitors: number[]
}

export const DEFAULT_AURA_SETTINGS: AuraSettings = {
  enabled: true,
  colorHex: '#38BDF8',
  thicknessPx: 6,
  opacity: 0.85,
  animation: true,
  showControlBar: true,
  barPosition: 'top-center',
  cursorIndicator: true,
  showInRecordings: false,
  humanPriorityMode: true,
  priorityPolicy: 'human_priority',
  excludedMonitors: [],
}

export interface OperationDisplay {
  operationId: string
  tool: string
  intent: string
  factual: string
  lifecycle: string
  outcomeMessage?: string | null
  startedAtMs: number
  finishedAtMs?: number | null
  visibleUntilMs: number
  monitorId?: number | null
}

export interface ControlBarSnapshot {
  state: string
  agentName: string
  currentOperation?: OperationDisplay | null
  lastOperation?: OperationDisplay | null
  remainingSeconds: number
  infinite: boolean
  pendingConfirmation: boolean
  humanPriorityPaused: boolean
  visualMonitors: number[]
  settings: AuraSettings
}

function readCachedAura(): AuraSettings {
  try {
    const raw = window.localStorage.getItem(AURA_PREFS_KEY)
    if (!raw) return DEFAULT_AURA_SETTINGS
    const cached = JSON.parse(raw) as Partial<AuraSettings> | null
    return { ...DEFAULT_AURA_SETTINGS, ...cached, showInRecordings: cached?.showInRecordings === true }
  } catch {
    return DEFAULT_AURA_SETTINGS
  }
}

function writeCachedAura(next: AuraSettings) {
  try { window.localStorage.setItem(AURA_PREFS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
}

type Status = 'off' | 'waiting' | 'paired'
type PairingConfig = { url: string; key: string }
type TunnelStatus = { id: string; running: boolean }

export interface AgentPermissions {
  systemInfo: boolean
  processesRead: boolean
  processesManage: boolean
  filesRead: boolean
  filesWrite: boolean
  screenView: boolean
  inputControl: boolean
  executeCatalog: boolean
}

export type AgentProfileChoice = {
  profile: 'low' | 'full' | 'custom'
  permissions: AgentPermissions
}

export interface AgentMonitorStamp {
  id: number
  name: string
  x: number
  y: number
  width: number
  height: number
}

export interface WorkspaceGrant {
  id: string
  label: string
  path: string
  readOnly: boolean
}

export interface AgentSessionSnapshot {
  sessionId: string
  active: boolean
  revoked: boolean
  controlPaused: boolean
  remainingSeconds: number
  infinite?: boolean
  client: {
    mode: string
    subject?: string | null
    clientId?: string | null
    clientName?: string | null
    clientVersion?: string | null
  }
  permissions: AgentPermissions
  authorizedDir?: string | null
  workspaces?: WorkspaceGrant[]
  approvedMonitors: number[]
  selectedMonitor?: AgentMonitorStamp | null
}

export interface AgentAuditEntry {
  correlationId: string
  timestampMs: number
  tool: string
  outcome: 'succeeded' | 'denied' | 'failed'
  appVersion: string
  identity: string
  summary: string
  intent?: string | null
  factual?: string | null
  monitorId?: number | null
  durationMs?: number | null
}

export async function getPairingConfig() {
  const config = await invoke<PairingConfig | null>('mcp_local_config')
  if (!config) throw new Error('Inicie o servidor MCP primeiro.')
  return config
}

export async function getApprovalCode() {
  const code = await invoke<string | null>('mcp_pc_approval_code')
  if (!code) throw new Error('Código OAuth indisponível.')
  return code
}

function restoreAppearance() {
  void invoke('mcp_agent_update_aura_settings', { settings: readCachedAura() }).catch(() => null)
}

export function useMcpPairing(record: UiDiagnostic, inspectAgents: boolean) {
  const available = hasNativeAgent()
  const [status, setStatus] = useState<Status>('off')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null)
  const [webUrl, setWebUrl] = useState<string | null>(null)
  const [approvalAvailable, setApprovalAvailable] = useState(false)
  const [agentSession, setAgentSession] = useState<AgentSessionSnapshot | null>(null)
  const [preferences, setPreferences] = useState(readAgentPreferences)
  const [rememberAuthorization, setRememberAuthorization] = useState(false)
  const { profile: profileChoice, monitorId: preparedMonitor, durationMinutes, remember: rememberDecision } = preferences
  const [pendingProfile, setPendingProfile] = useState<{ choice: AgentProfileChoice; monitorId?: number; monitorIds?: number[] } | null>(null)
  const [agentAudit, setAgentAudit] = useState<AgentAuditEntry[]>([])
  const [controlBar, setControlBar] = useState<ControlBarSnapshot | null>(null)
  const [auraSettings, setAuraSettings] = useState<AuraSettings>(readCachedAura)
  const restoredForActiveRef = useRef(false)
  const observeSession = inspectAgents || pendingProfile !== null
  useEffect(() => { writeAgentPreferences(preferences) }, [preferences])

  function setRememberDecision(remember: boolean) {
    setPreferences(previous => ({ ...previous, remember }))
  }

  async function forgetAuthorization() {
    try {
      await invoke('mcp_forget_resume')
      setRememberAuthorization(false)
      setFeedback('Autorização guardada removida. Para retirar também o acesso atual, encerre a sessão do agente.')
    } catch {
      setFeedback('Não foi possível remover a autorização guardada.')
    }
  }

  function setPreparedMonitor(monitorId: number | null) {
    setPreferences(previous => ({ ...previous, monitorId }))
  }

  useEffect(() => {
    if (!available || busy) return
    let active = true
    let timer: number
    let lastTunnelJson = ''
    let lastSessionJson = ''
    let lastAuditJson = ''
    let lastControlJson = ''
    async function poll() {
      let nextDelay = inspectAgents ? 1500 : 5000
      try {
        const next = await invoke<Status>('mcp_local_status')
        if (!active) return
        setStatus(prev => (prev === next ? prev : next))
        if (next === 'off') {
          nextDelay = inspectAgents ? 2000 : 5000
          lastTunnelJson = lastSessionJson = lastAuditJson = lastControlJson = ''
          setTunnel(null)
          setWebUrl(prev => (prev === null ? prev : null))
          setApprovalAvailable(prev => (prev ? false : prev))
          setAgentSession(null)
          setAgentAudit(previous => previous.length ? [] : previous)
          setControlBar(null)
        } else if (observeSession) {
          const [transport, url, canApprove, sessionSnap, auditItems, ctrlSnap] = await Promise.all([
            invoke<TunnelStatus | null>('mcp_tunnel_status').catch(() => null),
            invoke<string | null>('mcp_pc_web_url').catch(() => null),
            invoke<boolean>('mcp_pc_approval_available').catch(() => false),
            next === 'paired' ? invoke<AgentSessionSnapshot | null>('mcp_agent_session_snapshot').catch(() => null) : null,
            next === 'paired' ? invoke<AgentAuditEntry[]>('mcp_agent_audit_log').catch(() => []) : [],
            next === 'paired' ? invoke<ControlBarSnapshot | null>('mcp_agent_control_bar_snapshot').catch(() => null) : null,
          ])
          if (!active) return
          const nextTunnel = typeof transport?.id === 'string' ? transport : null
          const nextTunnelJson = nextTunnel ? JSON.stringify(nextTunnel) : ''
          if (nextTunnelJson !== lastTunnelJson) {
            lastTunnelJson = nextTunnelJson
            setTunnel(nextTunnel)
          }
          const nextUrl = typeof url === 'string' ? url : null
          setWebUrl(prev => (prev === nextUrl ? prev : nextUrl))
          const nextCanApprove = canApprove === true
          setApprovalAvailable(prev => (prev === nextCanApprove ? prev : nextCanApprove))
          const nextSession = sessionSnap && typeof sessionSnap === 'object' ? sessionSnap : null
          const nextSessionJson = nextSession ? JSON.stringify(nextSession) : ''
          if (!nextSession || nextSessionJson !== lastSessionJson) {
            lastSessionJson = nextSessionJson
            setAgentSession(nextSession)
          }
          const nextAudit = Array.isArray(auditItems) ? auditItems : []
          const nextAuditJson = nextAudit.length > 0 ? JSON.stringify(nextAudit) : ''
          if (nextAuditJson !== lastAuditJson) {
            lastAuditJson = nextAuditJson
            setAgentAudit(nextAudit)
          }
          const nextCtrl = ctrlSnap && typeof ctrlSnap === 'object' ? ctrlSnap : null
          const nextCtrlJson = nextCtrl ? JSON.stringify(nextCtrl) : ''
          if (!nextCtrl || nextCtrlJson !== lastControlJson) {
            lastControlJson = nextCtrlJson
            setControlBar(nextCtrl)
          }
        }
      } catch {
        if (active) {
          nextDelay = inspectAgents ? 2000 : 5000
          setStatus(prev => (prev === 'off' ? prev : 'off'))
          if (lastTunnelJson !== '') { lastTunnelJson = ''; setTunnel(null) }
          setWebUrl(prev => (prev === null ? prev : null))
          setApprovalAvailable(prev => (prev ? false : prev))
          lastSessionJson = ''
          setAgentSession(null)
          if (lastAuditJson !== '') { lastAuditJson = ''; setAgentAudit([]) }
          if (lastControlJson !== '') { lastControlJson = ''; setControlBar(null) }
        }
      } finally {
        if (active) timer = window.setTimeout(() => void poll(), nextDelay)
      }
    }
    void poll()
    return () => { active = false; window.clearTimeout(timer) }
  }, [available, busy, inspectAgents, observeSession])

  const cancelProfileRequest = useCallback(() => {
    setPendingProfile(null)
  }, [])

  useEffect(() => {
    if (status === 'off') {
      restoredForActiveRef.current = false
      return
    }
    if (status === 'paired') record('mcp_pairing', 'succeeded', { state: 'paired' })
    if (!restoredForActiveRef.current) {
      restoredForActiveRef.current = true
      restoreAppearance()
    }
  }, [status, record])

  const change = useCallback(async (enable: boolean) => {
    setBusy(true)
    setFeedback('')
    try {
      if (enable) {
        restoredForActiveRef.current = true
        await invoke('mcp_agent_set_duration', { minutes: durationMinutes })
        setStatus(await invoke<Status>('mcp_pc_start'))
        restoreAppearance()
      } else {
        cancelProfileRequest()
        await invoke('mcp_local_stop')
        setRememberAuthorization(false)
        setStatus('off')
        setTunnel(null)
        setWebUrl(null)
        setApprovalAvailable(false)
        setAgentSession(null)
        setControlBar(null)
      }
      record('mcp_pairing', 'succeeded', { state: enable ? 'started' : 'stopped' })
    } catch (error) {
      setFeedback(enable && typeof error === 'string' ? error : enable ? 'Não foi possível iniciar o servidor MCP.' : 'Não foi possível parar o servidor MCP. Use Desligar servidor MCP na bandeja.')
      record('mcp_pairing', 'failed', { state: enable ? 'start' : 'stop' })
    } finally {
      setBusy(false)
    }
  }, [cancelProfileRequest, durationMinutes, record])

  async function connectTunnel(id: string, apiKey: string) {
    setBusy(true)
    setFeedback('')
    try {
      if (status === 'off') await invoke('mcp_agent_set_duration', { minutes: durationMinutes })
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

  async function prepareChatGpt() {
    await copyWebUrl()
    await openTunnelPage('chat_gpt')
  }

  async function copyApprovalCode() {
    try {
      await navigator.clipboard.writeText(await getApprovalCode())
      setFeedback('Código copiado. Cole na tela Autorizar diagnóstico.')
    } catch {
      setFeedback('Não foi possível copiar. Confira se a sessão HTTPS está ativa.')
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

  async function pauseAgentControl() {
    setBusy(true)
    setFeedback('')
    try {
      setAgentSession(await invoke<AgentSessionSnapshot>('mcp_agent_pause_control'))
      setFeedback('Controle pausado. Teclas e botões foram liberados.')
      record('mcp_pairing', 'succeeded', { state: 'agent_paused' })
    } catch (error) {
      setFeedback(typeof error === 'string' ? error : 'Não foi possível pausar o controle.')
    } finally {
      setBusy(false)
    }
  }

  async function resumeAgentControl() {
    setBusy(true)
    setFeedback('')
    try {
      setAgentSession(await invoke<AgentSessionSnapshot>('mcp_agent_resume_control'))
      setFeedback('Controle retomado.')
      record('mcp_pairing', 'succeeded', { state: 'agent_resumed' })
    } catch (error) {
      setFeedback(typeof error === 'string' ? error : 'Retomada de controle recusada.')
    } finally {
      setBusy(false)
    }
  }

  async function revokeAgentSession() {
    cancelProfileRequest()
    setBusy(true)
    setFeedback('')
    try {
      await invoke('mcp_agent_revoke_session')
      setRememberAuthorization(false)
      setAgentSession(null)
      setControlBar(null)
      setFeedback('Acesso do agente encerrado imediatamente.')
      record('mcp_pairing', 'succeeded', { state: 'agent_revoked' })
    } catch {
      setFeedback('Não foi possível encerrar a sessão do agente.')
    } finally {
      setBusy(false)
    }
  }

  async function grantAgentPermissions({ choice, monitorId, monitorIds }: NonNullable<typeof pendingProfile>) {
    if (busy || status !== 'paired' || !agentSession?.active || !agentSession.sessionId) return
    cancelProfileRequest()
    setBusy(true)
    setFeedback('Verificando as permissões do perfil.')
    try {
      const snap = await invoke<AgentSessionSnapshot>('mcp_agent_grant_permissions', {
        permissions: choice.permissions,
        expectedSessionId: agentSession.sessionId,
        allMonitors: choice.profile === 'full',
        monitorId: monitorId ?? null,
        ...(monitorIds ? { monitorIds } : {}),
        ...(rememberAuthorization ? { rememberAuthorization: true } : {}),
      })
      setAgentSession(snap)
      setFeedback(rememberAuthorization ? 'Perfil autorizado. Use Sair com segurança para guardar a autorização.' : 'Perfil autorizado para esta sessão.')
      record('mcp_pairing', 'succeeded', { state: 'agent_permissions_updated' })
    } catch (error) {
      setFeedback(typeof error === 'string' ? error : 'Permissões não autorizadas.')
      record('mcp_pairing', 'failed', { state: 'agent_permissions_denied' })
    } finally {
      setBusy(false)
    }
  }

  function requestProfile(choice: AgentProfileChoice, monitorId?: number) {
    const saved = preferences.customMonitorIds
    const monitorIds = choice.profile === 'custom' && choice.permissions.screenView && saved.length > 0
      ? [...new Set(monitorId === undefined ? saved : [...saved, monitorId])] : undefined
    const request = { choice, monitorId, monitorIds }
    setPreferences(previous => ({ ...previous, profile: choice }))
    setFeedback('')
    if (status === 'paired' && agentSession?.active) void grantAgentPermissions(request)
    else setPendingProfile(request)
  }

  async function clearAgentAudit() {
    try {
      await invoke('mcp_agent_clear_audit')
      setAgentAudit([])
      setFeedback('Terminal de auditoria limpo.')
    } catch {
      setFeedback('Não foi possível limpar o terminal de auditoria.')
    }
  }

  async function addWorkspace(readOnly: boolean) {
    setBusy(true)
    setFeedback('')
    try {
      setAgentSession(await invoke<AgentSessionSnapshot>('mcp_agent_add_workspace', { readOnly }))
      setFeedback('Pasta autorizada adicionada.')
    } catch (error) {
      setFeedback(typeof error === 'string' ? error : 'Seleção de pasta cancelada.')
    } finally {
      setBusy(false)
    }
  }

  async function removeWorkspace(id: string) {
    setBusy(true)
    try {
      setAgentSession(await invoke<AgentSessionSnapshot>('mcp_agent_remove_workspace', { id }))
      setFeedback('Pasta removida da sessão.')
    } catch {
      setFeedback('Não foi possível remover a pasta.')
    } finally {
      setBusy(false)
    }
  }

  async function setSessionDuration(minutes: number | null) {
    setFeedback('')
    try {
      const snap = await invoke<AgentSessionSnapshot | null>('mcp_agent_set_duration', { minutes })
      setPreferences(previous => ({ ...previous, durationMinutes: minutes }))
      if (snap) setAgentSession(snap)
      setFeedback(minutes === null ? 'Duração da sessão definida como infinita.' : `Duração da sessão ajustada para ${minutes} min.`)
    } catch (error) {
      setFeedback(typeof error === 'string' ? error : 'Não foi possível ajustar a duração da sessão.')
    }
  }

  async function setMonitorAuthorization(monitorId: number, authorized: boolean, select = false) {
    setBusy(true)
    setFeedback('')
    try {
      const snap = await invoke<AgentSessionSnapshot>('mcp_agent_set_monitor_authorization', {
        monitorId,
        authorized,
        select,
      })
      setAgentSession(snap)
      setPreferences(previous => ({
        ...previous,
        monitorId: select || !authorized ? snap.selectedMonitor?.id ?? null : previous.monitorId,
        customMonitorIds: previous.profile?.profile === 'custom' ? snap.approvedMonitors : previous.customMonitorIds,
      }))
      setFeedback(authorized ? 'Monitor liberado para o agente.' : 'Monitor impedido para o agente.')
    } catch (error) {
      setFeedback(typeof error === 'string' ? error : 'Não foi possível atualizar a autorização do monitor.')
    } finally {
      setBusy(false)
    }
  }

  async function updateAuraSettings(next: AuraSettings) {
    setAuraSettings(next)
    writeCachedAura(next)
    try {
      const snap = await invoke<ControlBarSnapshot | null>('mcp_agent_update_aura_settings', { settings: next })
      if (snap) setControlBar(snap)
    } catch { /* ignore when server is off */ }
  }

  return { available, status, busy, feedback, change, copy, exportFile, tunnel, webUrl, copyWebUrl,
    approvalAvailable, copyApprovalCode, prepareChatGpt, connectTunnel, copyTunnelId, openTunnelPage,
    agentSession, profileChoice, rememberDecision, setRememberDecision, rememberAuthorization, setRememberAuthorization, forgetAuthorization, preparedMonitor, setPreparedMonitor, profilePending: pendingProfile !== null, requestProfile, cancelProfileRequest, agentAudit, controlBar, auraSettings, updateAuraSettings, durationMinutes, setSessionDuration, setMonitorAuthorization,
    pauseAgentControl, resumeAgentControl, revokeAgentSession, clearAgentAudit, addWorkspace, removeWorkspace }
}
