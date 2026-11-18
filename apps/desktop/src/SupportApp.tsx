import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react'
import { History, Laptop, LifeBuoy, Settings, ShieldCheck, Users } from 'lucide-react'
import { getApiUrl, configureApi } from './services/apiClient'
import { hasNativeAgent } from './services/agentPairing'
import { closeRelayIfNative, type RelayStatus } from './services/relay'
import { connectSupportHost, connectSupportOperator, restoreSupportHost, errorMessage, type OperatorSession, type SupportResult, type HostSnapshot } from './services/support'
import { useHostConsentStatus } from './components/HostConsent'
import { NativeSessionIndicator } from './components/NativeSessionIndicator'
import { SupportReceive } from './components/SupportReceive'
import { SupportProvide } from './components/SupportProvide'
import { SupportConnections } from './components/SupportConnections'
import { SupportWorkspace } from './components/SupportWorkspace'
import { SupportHistory } from './components/SupportHistory'
import { UpdateNotification } from './components/UpdateNotification'
import { Alert } from './components/ui/alert'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card'
import { Checkbox } from './components/ui/checkbox'
import { Input } from './components/ui/input'
import { Label } from './components/ui/label'
import { cn } from './lib/utils'

// Compatibility tooling is loaded only on explicit request in provider mode.
const AdvancedTools = lazy(() => import('./App'))
const APP_VERSION = '0.1.1'
type Page = 'receive' | 'provide' | 'connections' | 'history' | 'settings' | 'advanced'
const titles: Record<Page, string> = { receive: 'Receber suporte', provide: 'Prestar suporte', connections: 'Computadores autorizados', history: 'Histórico', settings: 'Configurações', advanced: 'Ferramentas avançadas' }
function preference(key: string) { try { return window.localStorage.getItem(key) } catch { return null } }
function savePreference(key: string, value: string) { try { window.localStorage.setItem(key, value) } catch { /* Session preferences still work if storage is disabled. */ } }
function apiOrigin(input: string) {
  const url = new URL(input.trim())
  if ((url.protocol !== 'https:' && !(import.meta.env.DEV && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Informe somente a origem HTTPS da API, sem caminho ou credenciais.')
  return url.origin
}
function initialOrigin() { try { return apiOrigin(preference('remotedesk.apiOrigin') || getApiUrl()) } catch { return 'https://desk.reolicodeapi.com' } }

export default function SupportApp() {
  const [provider, setProvider] = useState(() => preference('remotedesk.supportMode') === 'true')
  const [page, setPage] = useState<Page>('receive')
  const [apiUrl, setApiUrl] = useState(initialOrigin)
  const [draftApi, setDraftApi] = useState(apiUrl)
  const [session, setSession] = useState<OperatorSession | null>(null)
  const [result, setResult] = useState<SupportResult | null>(null)
  const [prepared, setPrepared] = useState(false)
  const [snapshot, setSnapshot] = useState<HostSnapshot | null>(null)
  const [workspace, setWorkspace] = useState<RelayStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [updateTrigger, setUpdateTrigger] = useState(0)
  const consent = useHostConsentStatus()
  const heading = useRef<HTMLHeadingElement>(null)
  const current = useRef({ provider, apiUrl, token: session?.accessToken }); current.current = { provider, apiUrl, token: session?.accessToken }
  const epoch = useRef(0)
  const renderedEpoch = epoch.current
  useEffect(() => { heading.current?.focus() }, [page])
  useEffect(() => () => { epoch.current++ }, [])
  useEffect(() => {
    if (!hasNativeAgent()) return
    let live = true
    void restoreSupportHost(apiUrl).then(host => { if (live && host) setPrepared(true) })
      .catch(error => { if (live) setError(errorMessage(error)) })
    return () => { live = false }
  }, [apiUrl])
  useEffect(() => {
    if (!session) return
    const timer = window.setTimeout(() => {
      // Clear credentials immediately even when the native close cannot be confirmed.
      setSession(null); setResult(null); setWorkspace(null); configureApi(apiUrl, '', 'bearer'); epoch.current++
      const expiredEpoch = epoch.current
      setNotice('Seu acesso de prestador expirou. Entre novamente para continuar.')
      void closeRelayIfNative().catch(() => { if (epoch.current === expiredEpoch) setError('Acesso removido, mas o fechamento local não foi confirmado. Use a parada pela bandeja do Windows.') })
    }, Math.max(0, session.expiresAt - Date.now()))
    return () => { window.clearTimeout(timer) }
  }, [session, apiUrl])
  async function clearAccess() {
    // Retaining the old token is never necessary to retry a native local stop.
    epoch.current++; setSession(null); setResult(null); setWorkspace(null); configureApi(apiUrl, '', 'bearer')
    await closeRelayIfNative()
  }
  async function toggleProvider(enabled: boolean) {
    if (busy) return; setBusy(true); setError('')
    try {
      if (!enabled) await clearAccess()
      setProvider(enabled); savePreference('remotedesk.supportMode', String(enabled)); if (!enabled) setPage('receive')
      setNotice(enabled ? 'Modo prestador ativado. Entre em Prestar suporte com sua conta.' : 'Modo prestador desativado. Este computador ainda pode receber pedidos com sua aprovação.')
    } catch (error) { setError(errorMessage(error)) } finally { setBusy(false) }
  }
  const acceptResult = useCallback((next: SupportResult) => {
    if (!current.current.provider || !current.current.token) return false
    setResult(next)
    return true
  }, [])
  async function connect(id: string, role: 'host' | 'operator') {
    if (busy) return; setBusy(true); setError(''); const attempt = epoch.current
    try {
      const status = role === 'host' ? await connectSupportHost(apiUrl, id) : session ? await connectSupportOperator(apiUrl, id, session.accessToken) : null
      if (attempt !== epoch.current) { await closeRelayIfNative(); return }
      if (!status) throw new Error('Entre como prestador antes de conectar.')
      setWorkspace(status)
    } catch (error) { setError(errorMessage(error)) } finally { setBusy(false) }
  }
  function navigate(destination: Page) { setPage(destination); setError(''); setNotice('') }
  const activeRequest = !!result && ['PENDING', 'APPROVED'].includes(result.request.status) && Date.parse(result.request.expiresAt) > Date.now()
  const nav = (id: Page, Icon: typeof Laptop) => <Button key={id} variant="ghost" aria-current={page === id ? 'page' : undefined} onClick={() => navigate(id)} className={cn('h-8 justify-start gap-2 px-3 text-xs font-medium', page === id && 'bg-domus-paper text-domus-accent')}><Icon aria-hidden="true" />{titles[id]}</Button>
  if (provider && page === 'advanced') return <Suspense fallback={<p role="status">Carregando ferramentas…</p>}><div className="space-y-3"><div className="space-y-3 p-4"><Button variant="outline" onClick={() => navigate('settings')}>Voltar às configurações</Button><Alert variant="warning">Área técnica para administrar identidades existentes e investigar contratos legados. O atendimento por código fica na navegação simplificada.</Alert></div><AdvancedTools /></div></Suspense>
  return <div className={cn('min-h-screen bg-domus-bg', provider && 'md:grid md:grid-cols-[216px_minmax(0,1fr)]')}>
    {provider ? <aside className="flex flex-col justify-between border-b border-domus-border bg-domus-surface md:sticky md:top-0 md:h-screen md:overflow-y-auto md:border-b-0 md:border-r"><div><div className="border-b border-domus-border px-4 py-3.5"><p className="text-sm font-bold tracking-tight text-domus-ink">Domus RemoteDesk</p><p className="text-[11px] text-domus-muted">Console de Suporte Técnico</p></div><nav aria-label="Navegação principal" className="flex flex-col gap-1 p-2.5"><p className="px-2.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-domus-muted">Atendimento</p>{nav('provide', ShieldCheck)}{nav('connections', Users)}<p className="px-2.5 pt-3 text-[10px] font-semibold uppercase tracking-wider text-domus-muted">Local</p>{nav('receive', LifeBuoy)}{nav('history', History)}{nav('settings', Settings)}</nav></div><p className="border-t border-domus-border px-4 py-3 text-[11px] text-domus-muted">v{APP_VERSION} · Aprovação local obrigatória</p></aside>
      : <header className="border-b border-domus-border bg-domus-surface px-4 py-2.5"><div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2.5"><span className="inline-flex size-2.5 rounded-full bg-domus-accent" aria-hidden="true" /><span className="text-sm font-bold tracking-tight">Domus RemoteDesk</span><span className="text-xs text-domus-muted">v{APP_VERSION}</span></div><nav aria-label="Navegação principal" className="flex flex-wrap items-center gap-1">{nav('receive', LifeBuoy)}{nav('history', History)}{nav('settings', Settings)}</nav></div></header>}
    <div className="min-w-0"><header className="border-b border-domus-border bg-domus-surface/50 px-4 py-3 md:px-6"><div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2"><h1 ref={heading} tabIndex={-1} className="rounded text-base font-semibold tracking-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">{titles[page]}</h1><div className="flex flex-wrap items-center gap-2">{session && <span className="text-xs text-domus-muted">Prestador: <strong className="text-domus-ink">{session.name}</strong> · até {new Date(session.expiresAt).toLocaleTimeString()}</span>}<Badge variant={provider ? 'info' : 'neutral'}>{provider ? 'Modo prestador ativado' : 'Modo receber suporte'}</Badge>{session && <Button variant="outline" size="sm" disabled={busy} onClick={() => { setBusy(true); setError(''); void clearAccess().catch(error => setError(errorMessage(error))).finally(() => setBusy(false)) }}>Sair e encerrar acesso</Button>}</div></div></header>
      <main className={cn('mx-auto space-y-4 p-4 md:p-5', provider ? 'max-w-5xl' : 'max-w-4xl')} aria-busy={busy}>
        <UpdateNotification apiUrl={apiUrl} currentVersion={APP_VERSION} manualTrigger={updateTrigger} />
        {hasNativeAgent() && <NativeSessionIndicator />}
        {error && <div className="space-y-2"><Alert variant="danger" role="alert">{error}</Alert>{error.includes('Incompatibilidade de versão') && <Button type="button" size="sm" onClick={() => window.open(`${apiUrl}/download`, '_blank')} className="gap-2 bg-domus-accent text-white">Baixar versão compatível</Button>}</div>}{notice && <p role="status" className="text-xs text-domus-muted">{notice}</p>}
        {workspace && <SupportWorkspace key={workspace.generation} initial={workspace} />}
        <div hidden={page !== 'receive'}><SupportReceive key={apiUrl} apiUrl={apiUrl} prepared={prepared} setPrepared={setPrepared} entries={consent.entries} onEntries={consent.setEntries} onSnapshot={setSnapshot} onConnect={id => void connect(id, 'host')} /></div>
        {provider && <><div hidden={page !== 'provide'}><SupportProvide key={apiUrl} apiUrl={apiUrl} session={session} onSession={next => { if (epoch.current === renderedEpoch && current.current.provider && current.current.apiUrl === apiUrl) { setSession(next); configureApi(apiUrl, next.accessToken, 'bearer') } }} result={result} onResult={acceptResult} onConnect={id => void connect(id, 'operator')} /></div><div hidden={page !== 'connections'}><SupportConnections apiUrl={apiUrl} session={session} hasActiveRequest={activeRequest} onResult={next => { if (acceptResult(next)) setPage('provide') }} /></div></>}
        {page === 'history' && <SupportHistory apiUrl={apiUrl} session={provider ? session : null} snapshot={snapshot} prepared={prepared} requestId={result?.request.id} />}
        {page === 'settings' && <Card><CardHeader><CardTitle>Como você usa este aplicativo?</CardTitle><CardDescription>Quem recebe suporte não precisa entrar com conta. Ative o modo prestador somente para atender outras pessoas.</CardDescription></CardHeader><CardContent className="space-y-4"><Label className="flex items-center gap-3"><Checkbox checked={provider} disabled={busy} onChange={e => void toggleProvider(e.target.checked)} />Modo prestador de suporte</Label><p className="text-xs text-domus-muted">Ativar mostra as ferramentas de atendimento; as permissões continuam sendo conferidas pela API. Desativar remove o acesso do prestador e solicita o encerramento do canal local.</p><div className="flex items-center justify-between rounded-lg border border-domus-border bg-domus-paper/40 p-3"><div><p className="text-xs font-semibold text-domus-ink">Atualizações do sistema</p><p className="text-[11px] text-domus-muted">Instalada: v{APP_VERSION}</p></div><Button type="button" variant="outline" size="sm" onClick={() => setUpdateTrigger(t => t + 1)}>Verificar agora</Button></div><details><summary className="cursor-pointer rounded text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">Configuração avançada da API</summary><form className="mt-3 flex flex-col gap-3" onSubmit={e => {
          e.preventDefault(); if (busy) return; setBusy(true); setError('')
          void (async () => { const next = apiOrigin(draftApi); await clearAccess(); setPrepared(false); setSnapshot(null); consent.setEntries([]); setApiUrl(next); configureApi(next, '', 'bearer'); savePreference('remotedesk.apiOrigin', next); setNotice('Destino da API alterado. Prepare novamente este computador ou entre com sua conta.') })().catch(error => setError(errorMessage(error))).finally(() => setBusy(false))
        }}><Label htmlFor="support-api">Origem HTTPS da API<Input id="support-api" type="url" value={draftApi} disabled={busy} required onChange={e => setDraftApi(e.target.value)} /></Label><p className="text-xs text-domus-muted">Altere somente se o administrador indicar outro servidor confiável. A mudança encerra o acesso atual; nenhuma senha será enviada automaticamente.</p><Button disabled={busy}>Aplicar servidor e encerrar acesso atual</Button></form></details>{provider && <Button variant="outline" size="sm" onClick={() => navigate('advanced')}>Abrir ferramentas avançadas de compatibilidade</Button>}</CardContent></Card>}
      </main>
    </div>
  </div>
}
