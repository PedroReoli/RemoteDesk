import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { hasNativeAgent } from '../services/agentPairing'
import type { UiDiagnostic } from '../types/uiEvents'

const AGENT_PREFS_KEY = 'domus.agent.preferences.v1'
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
  humanPriorityMode: boolean
  priorityPolicy: 'human_priority' | 'shared' | 'exclusive_temp'
  simpleHotkeysEnabled: boolean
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
  humanPriorityMode: true,
  priorityPolicy: 'human_priority',
  simpleHotkeysEnabled: false,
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
    return { ...DEFAULT_AURA_SETTINGS, ...(JSON.parse(raw) as Partial<AuraSettings>) }
  } catch {
    return DEFAULT_AURA_SETTINGS
  }
}

function writeCachedAura(next: AuraSettings) {
  try { window.localStorage.setItem(AURA_PREFS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
}

export interface CachedAgentPreferences {
  durationMinutes: number | null
  approvedMonitorIds: number[]
  selectedMonitorId: number | null
  permissions?: AgentPermissions
}

function readCachedPrefs(): CachedAgentPreferences {
  try {
    const raw = window.localStorage.getItem(AGENT_PREFS_KEY)
    if (!raw) return { durationMinutes: 30, approvedMonitorIds: [], selectedMonitorId: null }
    const parsed = JSON.parse(raw) as Partial<CachedAgentPreferences>
    return {
      durationMinutes: parsed.durationMinutes === undefined ? 30 : parsed.durationMinutes,
      approvedMonitorIds: Array.isArray(parsed.approvedMonitorIds) ? parsed.approvedMonitorIds.filter((n): n is number => typeof n === 'number') : [],
      selectedMonitorId: typeof parsed.selectedMonitorId === 'number' ? parsed.selectedMonitorId : null,
      permissions: parsed.permissions && typeof parsed.permissions === 'object' ? parsed.permissions : undefined,
    }
  } catch {
    return { durationMinutes: 30, approvedMonitorIds: [], selectedMonitorId: null }
  }
}

function writeCachedPrefs(patch: Partial<CachedAgentPreferences>): CachedAgentPreferences {
  const next = { ...readCachedPrefs(), ...patch }
  try { window.localStorage.setItem(AGENT_PREFS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  return next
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

export function useMcpPairing(record: UiDiagnostic) {
  const available = hasNativeAgent()
  const [status, setStatus] = useState<Status>('off')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null)
  const [webUrl, setWebUrl] = useState<string | null>(null)
  const [approvalAvailable, setApprovalAvailable] = useState(false)
  const [agentSession, setAgentSession] = useState<AgentSessionSnapshot | null>(null)
  const [agentAudit, setAgentAudit] = useState<AgentAuditEntry[]>([])
  const [controlBar, setControlBar] = useState<ControlBarSnapshot | null>(null)
  const [auraSettings, setAuraSettings] = useState<AuraSettings>(readCachedAura)
  const [durationMinutes, setDurationMinutes] = useState<number | null>(() => readCachedPrefs().durationMinutes)
  const [cachedPrefs, setCachedPrefs] = useState<CachedAgentPreferences>(() => readCachedPrefs())
  const hydratedRef = useRef(false)
  const restoredForActiveRef = useRef(false)

  function saveCachedPermissions(permissions: AgentPermissions) {
    setCachedPrefs(writeCachedPrefs({ permissions }))
  }

  async function restoreCachedPrefs() {
    const prefs = readCachedPrefs()
    const aura = readCachedAura()
    await invoke<AgentSessionSnapshot | null>('mcp_agent_set_duration', { minutes: prefs.durationMinutes }).catch(() => null)
    await invoke<ControlBarSnapshot | null>('mcp_agent_update_aura_settings', { settings: aura }).catch(() => null)
    let latest: AgentSessionSnapshot | null = null
    if (prefs.permissions) {
      latest = await invoke<AgentSessionSnapshot>('mcp_agent_restore_cached_permissions', {
        permissions: prefs.permissions,
      }).catch(() => latest)
    }
    for (const id of prefs.approvedMonitorIds) {
      latest = await invoke<AgentSessionSnapshot>('mcp_agent_set_monitor_authorization', {
        monitorId: id,
        authorized: true,
        select: id === prefs.selectedMonitorId,
      }).catch(() => latest)
    }
    if (latest) setAgentSession(latest)
  }

  useEffect(() => {
    if (!available || hydratedRef.current) return
    hydratedRef.current = true
    const prefs = readCachedPrefs()
    if (prefs.durationMinutes !== 30) {
      void invoke('mcp_agent_set_duration', { minutes: prefs.durationMinutes }).catch(() => null)
    }
  }, [available])

  useEffect(() => {
    if (!available || busy) return
    let active = true
    let timer: number
    let lastTunnelJson = ''
    let lastSessionJson = ''
    let lastAuditJson = ''
    let lastControlJson = ''
    async function poll() {
      let nextDelay = 1500
      try {
        const next = await invoke<Status>('mcp_local_status')
        if (!active) return
        setStatus(prev => (prev === next ? prev : next))
        if (next === 'off') {
          nextDelay = 2000
          if (lastTunnelJson !== '') { lastTunnelJson = ''; setTunnel(null) }
          setWebUrl(prev => (prev === null ? prev : null))
          setApprovalAvailable(prev => (prev ? false : prev))
          if (lastSessionJson !== '') { lastSessionJson = ''; setAgentSession(null) }
          if (lastAuditJson !== '') { lastAuditJson = ''; setAgentAudit([]) }
          if (lastControlJson !== '') { lastControlJson = ''; setControlBar(null) }
        } else {
          const [transport, url, canApprove, sessionSnap, auditItems, ctrlSnap] = await Promise.all([
            invoke<TunnelStatus | null>('mcp_tunnel_status').catch(() => null),
            invoke<string | null>('mcp_pc_web_url').catch(() => null),
            invoke<boolean>('mcp_pc_approval_available').catch(() => false),
            invoke<AgentSessionSnapshot | null>('mcp_agent_session_snapshot').catch(() => null),
            invoke<AgentAuditEntry[]>('mcp_agent_audit_log').catch(() => []),
            invoke<ControlBarSnapshot | null>('mcp_agent_control_bar_snapshot').catch(() => null),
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
          if (nextSessionJson !== lastSessionJson) {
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
          if (nextCtrlJson !== lastControlJson) {
            lastControlJson = nextCtrlJson
            setControlBar(nextCtrl)
          }
        }
      } catch {
        if (active) {
          nextDelay = 2000
          setStatus(prev => (prev === 'off' ? prev : 'off'))
          if (lastTunnelJson !== '') { lastTunnelJson = ''; setTunnel(null) }
          setWebUrl(prev => (prev === null ? prev : null))
          setApprovalAvailable(prev => (prev ? false : prev))
          if (lastSessionJson !== '') { lastSessionJson = ''; setAgentSession(null) }
          if (lastAuditJson !== '') { lastAuditJson = ''; setAgentAudit([]) }
          if (lastControlJson !== '') { lastControlJson = ''; setControlBar(null) }
        }
      } finally {
        if (active) timer = window.setTimeout(() => void poll(), nextDelay)
      }
    }
    void poll()
    return () => { active = false; window.clearTimeout(timer) }
  }, [available, busy])

  useEffect(() => {
    if (status === 'off') {
      restoredForActiveRef.current = false
      return
    }
    if (status === 'paired') record('mcp_pairing', 'succeeded', { state: 'paired' })
    if (!restoredForActiveRef.current) {
      restoredForActiveRef.current = true
      void restoreCachedPrefs()
    }
  }, [status, record])

  async function change(enable: boolean) {
    setBusy(true)
    setFeedback('')
    try {
      if (enable) {
        restoredForActiveRef.current = true
        setStatus(await invoke<Status>('mcp_pc_start'))
        void restoreCachedPrefs()
      } else {
        await invoke('mcp_local_stop')
        setStatus('off')
        setTunnel(null)
        setWebUrl(null)
        setApprovalAvailable(false)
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
    setBusy(true)
    setFeedback('')
    try {
      await invoke('mcp_agent_revoke_session')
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

  async function grantAgentPermissions(permissions: AgentPermissions, chooseDir: boolean, monitorId?: number) {
    setBusy(true)
    setFeedback('')
    try {
      const snap = await invoke<AgentSessionSnapshot>('mcp_agent_grant_permissions', {
        permissions,
        chooseDir,
        monitorId: monitorId ?? null,
      })
      setAgentSession(snap)
      setCachedPrefs(writeCachedPrefs({
        permissions: snap.permissions,
        approvedMonitorIds: snap.approvedMonitors,
        selectedMonitorId: snap.selectedMonitor?.id ?? null,
      }))
      setFeedback('Permissões do agente atualizadas.')
      record('mcp_pairing', 'succeeded', { state: 'agent_permissions_updated' })
    } catch (error) {
      setFeedback(typeof error === 'string' ? error : 'Permissões não autorizadas.')
      record('mcp_pairing', 'failed', { state: 'agent_permissions_denied' })
    } finally {
      setBusy(false)
    }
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
    setDurationMinutes(minutes)
    setCachedPrefs(writeCachedPrefs({ durationMinutes: minutes }))
    setFeedback('')
    try {
      const snap = await invoke<AgentSessionSnapshot | null>('mcp_agent_set_duration', { minutes })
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
      if (status === 'off' && authorized) {
        setStatus(await invoke<Status>('mcp_pc_start'))
      }
      const snap = await invoke<AgentSessionSnapshot>('mcp_agent_set_monitor_authorization', {
        monitorId,
        authorized,
        select,
      })
      setAgentSession(snap)
      setCachedPrefs(writeCachedPrefs({
        permissions: snap.permissions,
        approvedMonitorIds: snap.approvedMonitors,
        selectedMonitorId: snap.selectedMonitor?.id ?? null,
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
    agentSession, agentAudit, controlBar, auraSettings, updateAuraSettings, cachedPrefs, saveCachedPermissions, durationMinutes, setSessionDuration, setMonitorAuthorization,
    pauseAgentControl, resumeAgentControl, revokeAgentSession, grantAgentPermissions, clearAgentAudit, addWorkspace, removeWorkspace }
}
