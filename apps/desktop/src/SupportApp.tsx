import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { Inbox, Link2 } from 'lucide-react'
import { getApiUrl, configureApi } from './services/apiClient'
import { hasNativeAgent } from './services/agentPairing'
import { closeRelayIfNative, relayStatus, type RelayStatus } from './services/relay'
import { connectSupportHost, connectSupportOperator, restoreSupportHost, errorMessage, type OperatorSession, type SupportResult } from './services/support'
import { useHostConsentStatus } from './components/HostConsent'
import { NativeSessionIndicator } from './components/NativeSessionIndicator'
import { SupportReceive } from './components/SupportReceive'
import { SupportProvide } from './components/SupportProvide'
import { SupportConnections } from './components/SupportConnections'
import { SupportWorkspace } from './components/SupportWorkspace'
import { SupportConnectionDiagram } from './components/SupportComputer'
import { diagnosticRequestId, SupportFailure } from './components/SupportFailure'
import type { StartPage } from './components/SupportSettings'
import { UpdateNotification } from './components/UpdateNotification'
import { Alert } from './components/ui/alert'
import { Button } from './components/ui/button'
import { cn } from './lib/utils'
import { AppShell, isConnectionPage } from './components/AppShell'
import { useOperationLog } from './hooks/useOperationLog'
import { useMcpPairing } from './hooks/useMcpPairing'
import { useColorTheme } from './hooks/useColorTheme'
import { useSidebarLayout } from './hooks/useSidebarLayout'
import { useTutorial } from './hooks/useTutorial'
import { useToasts } from './hooks/useToasts'
import type { ToastInput, ToastItem } from './types/toast'
import { createCorrelationId } from './services/uiEventLog'
import { readSupportInvite } from './services/supportInvite'
import type { UiAction, UiOutcome } from './types/uiEvents'
import type { NavPage } from './components/LeftSidebar'

// Compatibility tooling is loaded only on explicit request in provider mode.
const AdvancedTools = lazy(() => import('./App'))
const SupportHistory = lazy(() => import('./components/SupportHistory').then(module => ({ default: module.SupportHistory })))
const SupportSettings = lazy(() => import('./components/SupportSettings').then(module => ({ default: module.SupportSettings })))
const AboutRemoteDesk = lazy(() => import('./components/AboutRemoteDesk').then(module => ({ default: module.AboutRemoteDesk })))
const McpPairingCard = lazy(() => import('./components/McpPairingCard').then(module => ({ default: module.McpPairingCard })))
const AgentsWorkspace = lazy(() => import('./components/AgentsWorkspace').then(module => ({ default: module.AgentsWorkspace })))
const APP_VERSION = '0.1.48'
type Page = NavPage | 'advanced'
function preference(key: string) { try { return window.localStorage.getItem(key) } catch { return null } }
function savePreference(key: string, value: string) { try { window.localStorage.setItem(key, value) } catch { /* Session preferences still work if storage is disabled. */ } }
function apiOrigin(input: string) {
  const url = new URL(input.trim())
  if ((url.protocol !== 'https:' && !(import.meta.env.DEV && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Informe somente a origem HTTPS da API, sem caminho ou credenciais.')
  return url.origin
}
function initialOrigin() { try { return apiOrigin(preference('remotedesk.apiOrigin') || getApiUrl()) } catch { return 'https://desk.reolicodeapi.com' } }
function initialPage(): StartPage {
  const saved = preference('remotedesk.startPage')
  return saved === 'agents' || saved === 'history' ? saved : 'receive'
}

export default function SupportApp() {
  const { theme, setTheme } = useColorTheme()
  const [fullWidth, setFullWidth] = useState(() => preference('remotedesk.fullWidth') === 'true')
  const [animateViews, setAnimateViews] = useState(() => preference('remotedesk.animateViews') !== 'false')
  const [startPage, setStartPage] = useState(initialPage)
  const [autostart, setAutostart] = useState(false)
  const [alwaysOnMcp, setAlwaysOnMcp] = useState(() => preference('remotedesk.alwaysOnMcp') === 'true')
  const [keepMcpInTray, setKeepMcpInTray] = useState(() => preference('remotedesk.keepMcpInTray') !== 'false')
  const [provider, setProvider] = useState(() => preference('remotedesk.supportMode') === 'true')
  const [page, setPage] = useState<Page>(startPage)
  const [apiUrl] = useState(initialOrigin)
  const [session, setSession] = useState<OperatorSession | null>(null)
  const [result, setResult] = useState<SupportResult | null>(null)
  const [prepared, setPrepared] = useState(false)
  const [pendingInvite, setPendingInvite] = useState<string | null>(null)
  const [workspace, setWorkspace] = useState<RelayStatus | null>(null)
  const [connectingTo, setConnectingTo] = useState<string | null>(null)
  const [observedCipher, setObservedCipher] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [failedRequestId, setFailedRequestId] = useState<string>()
  const [notice, setNotice] = useState('')
  const [updateTrigger, setUpdateTrigger] = useState(0)
  const consent = useHostConsentStatus()
  const { record, correlationId, events } = useOperationLog()
  const { push, dismiss, visible, grouped } = useToasts()
  const pageRef = useRef(page)
  pageRef.current = page
  const shellEvent = useCallback((action: UiAction, outcome: UiOutcome, detail?: Record<string, string | number | boolean | null>) => {
    record({ screen: pageRef.current, action, outcome, detail })
  }, [record])
  const pairing = useMcpPairing(shellEvent, page === 'agents')
  const changeMcp = pairing.change
  const mcpAutoStarted = useRef(false)
  const view = useRef<HTMLElement>(null)
  useEffect(() => {
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => {
        performance.mark('remotedesk:first-view-painted')
        if (hasNativeAgent()) void invoke('mark_main_view_ready').catch(() => {})
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [])
  useEffect(() => {
    const node = view.current
    if (!animateViews || !node?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const animation = node.animate([{ opacity: 0.8 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' })
    void animation.finished.catch(() => { /* Navigation can cancel the transition. */ })
    return () => animation.cancel()
  }, [page, animateViews])
  useEffect(() => {
    if (!hasNativeAgent()) return
    void invoke<boolean>('get_windows_autostart').then(v => setAutostart(v === true)).catch(() => {})
  }, [])
  useEffect(() => {
    if (!hasNativeAgent() || preference('remotedesk.keepMcpInTray') !== 'false') return
    void invoke('mcp_set_keep_in_tray', { enabled: false }).catch(err => setError(errorMessage(err)))
  }, [])
  useEffect(() => {
    if (!hasNativeAgent() || !alwaysOnMcp || mcpAutoStarted.current) return
    if (pairing.status !== 'off') { mcpAutoStarted.current = true; return }
    const delay = import.meta.env.VITEST ? 0 : 1200
    const timer = window.setTimeout(() => { mcpAutoStarted.current = true; void changeMcp(true) }, delay)
    return () => window.clearTimeout(timer)
  }, [alwaysOnMcp, changeMcp, pairing.status])
  function toggleAlwaysOnMcp(enabled: boolean) {
    mcpAutoStarted.current = false
    setAlwaysOnMcp(enabled)
    savePreference('remotedesk.alwaysOnMcp', String(enabled))
  }
  async function toggleKeepMcpInTray(enabled: boolean) {
    try {
      await invoke('mcp_set_keep_in_tray', { enabled })
      savePreference('remotedesk.keepMcpInTray', String(enabled))
      setKeepMcpInTray(enabled)
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  const receiving = page !== 'provide' && page !== 'connections'
  const notify = useCallback((input: ToastInput, outcome: UiOutcome) => {
    const event = record({ screen: pageRef.current, action: 'toast_show', outcome, correlationId: input.correlationId, detail: { kind: input.kind ?? 'info' } })
    return push({ ...input, correlationId: event.correlationId })
  }, [record, push])
  const dismissToast = (toast: ToastItem) => {
    dismiss(toast.id)
    record({ screen: page, action: 'toast_dismiss', outcome: 'succeeded', correlationId: toast.correlationId, detail: { kind: toast.kind } })
  }
  const current = useRef({ provider, apiUrl, token: session?.accessToken }); current.current = { provider, apiUrl, token: session?.accessToken }
  const epoch = useRef(0)
  const connectInFlight = useRef(false)
  const renderedEpoch = epoch.current
  useEffect(() => () => { epoch.current++ }, [])
  useEffect(() => {
    if (!hasNativeAgent()) return
    let live = true
    const run = () => {
      void restoreSupportHost(apiUrl).then(host => { if (live && host) setPrepared(true) })
        .catch(error => { if (live) setError(errorMessage(error)) })
    }
    if (import.meta.env.VITEST) { run(); return () => { live = false } }
    const timer = window.setTimeout(run, 800)
    return () => { live = false; window.clearTimeout(timer) }
  }, [apiUrl])
  useEffect(() => {
    if (!session) return
    const timer = window.setTimeout(() => {
      // Clear credentials immediately even when the native close cannot be confirmed.
      setSession(null); setResult(null); setWorkspace(null); configureApi(apiUrl, '', 'bearer'); epoch.current++
      const expiredEpoch = epoch.current
      setNotice('Seu acesso de prestador expirou. Entre novamente para continuar.')
      const id = createCorrelationId()
      record({ screen: pageRef.current, action: 'expire', outcome: 'expired', correlationId: id })
      notify({ kind: 'warning', message: 'Acesso de prestador expirado. Entre novamente para continuar.', correlationId: id }, 'expired')
      void closeRelayIfNative().catch(() => { if (epoch.current === expiredEpoch) setError('Acesso removido, mas o fechamento local não foi confirmado. Use a parada pela bandeja do Windows.') })
    }, Math.max(0, session.expiresAt - Date.now()))
    return () => { window.clearTimeout(timer) }
  }, [session, apiUrl, notify, record])
  async function clearAccess() {
    // Retaining the old token is never necessary to retry a native local stop.
    epoch.current++; setSession(null); setResult(null); setWorkspace(null); setPendingInvite(null); configureApi(apiUrl, '', 'bearer')
    setFailedRequestId(undefined)
    await closeRelayIfNative()
  }
  async function toggleProvider(enabled: boolean, openProvider = false) {
    if (busy) return; setBusy(true); setError('')
    try {
      if (!enabled) await clearAccess()
      setProvider(enabled); savePreference('remotedesk.supportMode', String(enabled))
      if (!enabled) setPage('receive')
      else if (openProvider) setPage('provide')
      setNotice(enabled ? 'Modo prestador ativado. Entre em Prestar suporte com sua conta.' : 'Modo prestador desativado. Este computador ainda pode receber pedidos com sua aprovação.')
      notify({ kind: 'info', message: enabled ? 'Modo prestador ativado.' : 'Modo prestador desativado.' }, 'succeeded')
    } catch (error) { setError(errorMessage(error)) } finally { setBusy(false) }
  }
  const acceptResult = useCallback((next: SupportResult) => {
    if (!current.current.provider || !current.current.token) return false
    setResult(next)
    return true
  }, [])
  async function connect(id: string, role: 'host' | 'operator') {
    if (busy || connectInFlight.current) return
    connectInFlight.current = true
    setConnectingTo(role === 'host' ? 'Computador do prestador' : result?.request.id === id ? result.hostname : 'Computador atendido')
    setBusy(true)
    setError('')
    setFailedRequestId(undefined)
    const attempt = epoch.current
    const operationId = createCorrelationId()
    const startedAt = Date.now()
    const report = (outcome: UiOutcome) => record({
      screen: page, action: 'relay_start', outcome, correlationId: operationId, startedAt,
    })
    report('started')
    const loading = notify({ kind: 'loading', message: 'Preparando a conexão de suporte.', operationId, correlationId: operationId }, 'started')
    try {
      const status = role === 'host' ? await connectSupportHost(apiUrl, id) : session ? await connectSupportOperator(apiUrl, id, session.accessToken) : null
      if (attempt !== epoch.current) { await closeRelayIfNative(); return }
      if (!status) throw new Error('Entre como prestador antes de conectar.')
      setObservedCipher(null)
      setWorkspace(status)
      report('succeeded')
      notify({ kind: 'success', message: 'Conexão iniciada. Acompanhe o estado em Atendimento atual.', operationId, correlationId: operationId }, 'succeeded')
    } catch (error) {
      if (attempt === epoch.current) {
        setError(errorMessage(error))
        setFailedRequestId(diagnosticRequestId(id))
        report('failed')
        notify({ kind: 'error', message: 'A conexão de suporte não pôde ser iniciada.', operationId, correlationId: operationId }, 'failed')
      }
    } finally {
      connectInFlight.current = false
      setConnectingTo(null)
      if (attempt !== epoch.current) {
        dismiss(loading.id)
        report('cancelled')
      }
      setBusy(false)
    }
  }
  const activeRequest = !!result && ['PENDING', 'APPROVED'].includes(result.request.status) && Date.parse(result.request.expiresAt) > Date.now()
  const inviteBlocked = useRef(false)
  inviteBlocked.current = busy || activeRequest
  const clearPendingInvite = useCallback(() => setPendingInvite(null), [])
  useEffect(() => {
    if (!hasNativeAgent()) return
    let live = true
    let dispose: (() => void) | undefined
    const receiveInvite = async () => {
      if (!live) return
      const link = await invoke<string | null>('take_support_invite')
      if (!live || !link) return
      const code = readSupportInvite(link, apiUrl)
      const status = code && !inviteBlocked.current ? await relayStatus() : null
      if (!live) return
      if (!code || inviteBlocked.current || (status && !['closed', 'error'].includes(status.state))) {
        shellEvent('invite_open', 'failed', { reason: code ? 'active_session' : 'wrong_origin' })
        setNotice(code ? 'Encerre o atendimento ativo antes de abrir outro convite.' : 'O link não pertence ao servidor de suporte configurado.')
        return
      }
      setPendingInvite(code)
      setProvider(true)
      setPage('provide')
      setError('')
      setNotice('Convite recebido. Revise a solicitação antes de continuar.')
      shellEvent('invite_open', 'succeeded')
    }
    const report = () => { if (live) shellEvent('invite_open', 'failed', { reason: 'native_event' }) }
    void listen('support:invite', () => { void receiveInvite().catch(report) }).then(unlisten => {
      if (!live) { unlisten(); return }
      dispose = unlisten
      return receiveInvite()
    }).catch(report)
    return () => { live = false; dispose?.() }
  }, [apiUrl, shellEvent])
  const shellTutorial = useTutorial(shellEvent)
  const shellSidebar = useSidebarLayout()
  const openLogged = useRef(false)
  useEffect(() => {
    if (openLogged.current) return
    openLogged.current = true
    shellEvent('open_app', 'started', { version: APP_VERSION })
  }, [shellEvent])
  const navigate = useCallback((destination: Page) => {
    if (destination === page) return
    shellEvent('navigate', 'succeeded', { from: page, to: destination })
    setPage(destination); setError(''); setNotice(''); setFailedRequestId(undefined)
  }, [shellEvent, page])
  const copyDiagnostics = (requestId?: string) => {
    void (async () => {
      try {
        const mcpDiagnostics = hasNativeAgent() ? await invoke('mcp_agent_diagnostics').catch(() => null) : null
        const payload = JSON.stringify({ version: APP_VERSION, requestId: diagnosticRequestId(requestId), events, mcpDiagnostics }, null, 2)
        await navigator.clipboard.writeText(payload)
        setNotice('Diagnóstico copiado.')
      } catch {
        setNotice('Não foi possível copiar o diagnóstico.')
      }
    })()
  }
  if (provider && page === 'advanced') return <Suspense fallback={<p role="status">Carregando ferramentas…</p>}><div className="space-y-3"><div className="space-y-3 p-4"><Button variant="outline" onClick={() => navigate('settings')}>Voltar às configurações</Button><Alert variant="warning">Área técnica para administrar identidades existentes e investigar contratos legados. O atendimento por código fica na navegação simplificada.</Alert></div><AdvancedTools /></div></Suspense>
  function changeWidth(enabled: boolean) {
    setFullWidth(enabled)
    savePreference('remotedesk.fullWidth', String(enabled))
  }

  return <AppShell
    version={APP_VERSION}
    page={page}
    onOpenConnection={() => navigate('receive')}
    provider={provider}
    navigate={destination => navigate(destination as Page)}
    layout={shellSidebar.layout}
    onToggleContext={shellSidebar.toggleContext}
    tutorial={shellTutorial}
    toasts={{ visible, grouped, dismiss: dismissToast }}
    cipherReady={workspace ? observedCipher : null}
    correlationId={correlationId.current}
    eventCount={events.length}
    session={session}
    busy={busy}
    fullWidth={fullWidth}
    animateViews={animateViews}
    onToggleFullWidth={() => changeWidth(!fullWidth)}
    onExit={() => { setBusy(true); setError(''); void clearAccess().catch(error => setError(errorMessage(error))).finally(() => setBusy(false)) }}
  >
      <main ref={view} className={cn('domus-main', !fullWidth && 'domus-main--contained')} aria-busy={busy}>
        <UpdateNotification apiUrl={apiUrl} currentVersion={APP_VERSION} manualTrigger={updateTrigger} showManualFeedback={page === 'settings'} />
        {hasNativeAgent() && <NativeSessionIndicator />}
        {error && <div className="space-y-2"><SupportFailure requestId={failedRequestId} onCopy={copyDiagnostics}>{error}</SupportFailure>{error.includes('Incompatibilidade de versão') && <Button type="button" size="sm" onClick={() => window.open(`${apiUrl}/download`, '_blank')} className="gap-2 bg-domus-accent text-white">Baixar versão compatível</Button>}</div>}{notice && <p role="status" className="text-xs text-domus-muted">{notice}</p>}
        {connectingTo && (!workspace || workspace.state === 'closed') && <SupportConnectionDiagram peer={connectingTo} />}
        {workspace && <SupportWorkspace key={workspace.generation} initial={workspace} peerName={workspace.role === 'operator' && result?.request.id === workspace.requestId ? result.hostname : undefined} onCipherChange={setObservedCipher} onDiagnostic={shellEvent} onCopyDiagnostics={copyDiagnostics} />}
        {isConnectionPage(page) && <div className="domus-connection-nav domus-motion-enter">
          <nav aria-label="Tipo de atendimento" className="domus-connection-switch">
            <Button type="button" variant="ghost" aria-current={receiving ? 'page' : undefined} onClick={() => navigate('receive')}>Receber suporte</Button>
            <Button type="button" variant="ghost" aria-current={!receiving ? 'page' : undefined} disabled={busy} onClick={() => provider ? navigate('provide') : void toggleProvider(true, true)}>Prestar suporte</Button>
          </nav>
          <nav aria-label={receiving ? 'Opções para receber suporte' : 'Opções do prestador'} className="domus-connection-actions">
            {receiving ? <>
              <Button id="connection-requests" type="button" variant="outline" aria-current={page === 'requests' ? 'page' : undefined} onClick={() => navigate('requests')}><Inbox aria-hidden="true" />Pedidos recebidos</Button>
              <Button type="button" variant="outline" aria-current={page === 'invitations' ? 'page' : undefined} onClick={() => navigate('invitations')}><Link2 aria-hidden="true" />Convites e acessos</Button>
            </> : session && <Button type="button" size="sm" variant="ghost" aria-current={page === 'connections' ? 'page' : undefined} onClick={() => navigate('connections')}>Computadores autorizados</Button>}
          </nav>
        </div>}
        <div className="domus-motion-enter" hidden={!['receive', 'requests', 'invitations'].includes(page)}><SupportReceive key={apiUrl} view={page === 'requests' || page === 'invitations' ? page : 'receive'} apiUrl={apiUrl} prepared={prepared} setPrepared={setPrepared} entries={consent.entries} onEntries={consent.setEntries} connectionBusy={busy} onConnect={id => void connect(id, 'host')} onDiagnostic={shellEvent} onNavigate={navigate} /></div>
        {provider && <><div className="domus-motion-enter" hidden={page !== 'provide'}><SupportProvide key={apiUrl} apiUrl={apiUrl} session={session} onSession={next => { if (epoch.current === renderedEpoch && current.current.provider && current.current.apiUrl === apiUrl) { setSession(next); configureApi(apiUrl, next.accessToken, 'bearer') } }} result={result} onResult={acceptResult} connectionBusy={busy} onConnect={id => void connect(id, 'operator')} pendingInvite={pendingInvite} onInviteStaged={clearPendingInvite} onDiagnostic={shellEvent} /></div><div className="domus-motion-enter" hidden={page !== 'connections'}><SupportConnections apiUrl={apiUrl} session={session} hasActiveRequest={activeRequest} onResult={next => { if (acceptResult(next)) setPage('provide') }} /></div></>}
        <Suspense fallback={<p role="status" data-route-loading>Carregando esta tela…</p>}>
        {page === 'history' && <div className="domus-motion-enter"><SupportHistory apiUrl={apiUrl} session={provider ? session : null} prepared={prepared} requestId={result?.request.id} /></div>}
        {page === 'agents' && <AgentsWorkspace pairing={pairing} connectionCard={pairing.available ? <McpPairingCard pairing={pairing} keepInTray={keepMcpInTray} onKeepInTrayChange={toggleKeepMcpInTray} alwaysOn={alwaysOnMcp} onAlwaysOnChange={toggleAlwaysOnMcp} /> : null} />}
        {page === 'about' && <AboutRemoteDesk version={APP_VERSION} onConnection={() => navigate('receive')} onTutorial={() => {
          const trigger = document.activeElement
          shellTutorial.start(trigger instanceof HTMLElement ? trigger : null)
        }} />}
        {page === 'settings' && (
          <SupportSettings
            key={apiUrl}
            apiUrl={apiUrl}
            version={APP_VERSION}
            provider={provider}
            busy={busy}
            onToggleProvider={enabled => void toggleProvider(enabled)}
            onCheckUpdates={() => setUpdateTrigger(trigger => trigger + 1)}
            onOpenAdvanced={() => navigate('advanced')}
            fullWidth={fullWidth}
            onWidthChange={changeWidth}
            animateViews={animateViews}
            onAnimateViews={enabled => { setAnimateViews(enabled); savePreference('remotedesk.animateViews', String(enabled)) }}
            startPage={startPage}
            onStartPage={destination => { setStartPage(destination); savePreference('remotedesk.startPage', destination) }}
            eventCount={events.length}
            theme={theme}
            onThemeChange={setTheme}
            autostart={autostart}
            onToggleAutostart={enabled => {
              void invoke<boolean>('set_windows_autostart', { enabled })
                .then(val => { setAutostart(val); setNotice(val ? 'Inicialização com o Windows ativada.' : 'Inicialização com o Windows desativada.') })
                .catch(err => setError(errorMessage(err)))
            }}
            alwaysOnMcp={alwaysOnMcp}
            onToggleAlwaysOnMcp={toggleAlwaysOnMcp}
            onCopyDiagnostics={() => copyDiagnostics(workspace?.requestId)}
          />
        )}
        </Suspense>
      </main>
  </AppShell>
}
