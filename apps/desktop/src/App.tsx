import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Activity, Cable, CircleDot, ClipboardCheck, KeyRound, Laptop, LayoutDashboard, LockKeyhole, LogOut, MonitorUp, RefreshCw, ScrollText, ShieldCheck } from 'lucide-react'
import { configureApi, getApiUrl, getSessionRequestAudit, listDevices, login, type CatalogDevice, type SessionRequestAuditEvent } from './services/apiClient'
import { closeRelayIfNative } from './services/relay'
import { AgentPairing } from './components/AgentPairing'
import { HostConsent, HostConsentIndicator, useHostConsentStatus } from './components/HostConsent'
import { LocalPreview } from './components/LocalPreview'
import { NativeSessionIndicator } from './components/NativeSessionIndicator'
import { OperatorIdentity } from './components/OperatorIdentity'
import { OperatorSessionRequest } from './components/OperatorSessionRequest'
import { RelayPanel } from './components/RelayPanel'
import { Alert } from './components/ui/alert'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card'
import { Input } from './components/ui/input'
import { Label } from './components/ui/label'
import { cn } from './lib/utils'

type Page = 'catalog' | 'audit' | 'preview' | 'pairing' | 'host' | 'relay' | 'operator'

const APP_VERSION = '0.1.27'

const pages = [
  { id: 'catalog', label: 'Dispositivos', description: 'Acesse computadores autorizados', icon: LayoutDashboard },
  { id: 'audit', label: 'Auditoria', description: 'Revise o histórico do pedido', icon: ScrollText },
  { id: 'preview', label: 'Captura local', description: 'Diagnóstico deste computador', icon: MonitorUp },
  { id: 'pairing', label: 'Pareamento', description: 'Vincule a identidade do host', icon: Cable },
  { id: 'host', label: 'Consentimento no host', description: 'Decida pedidos recebidos', icon: ClipboardCheck },
  { id: 'relay', label: 'Relay TLS', description: 'Abra o canal protegido', icon: Activity },
  { id: 'operator', label: 'Identidade do operador', description: 'Gerencie a chave do operador', icon: KeyRound },
] as const satisfies ReadonlyArray<{ id: Page; label: string; description: string; icon: typeof Activity }>

const pageMetadata = Object.fromEntries(pages.map((item) => [item.id, item])) as Record<Page, (typeof pages)[number]>
const closeReasonLabels: Record<NonNullable<SessionRequestAuditEvent['reason']>, string> = {
  authorization_lost: 'autorização, concessão ou validade perdida',
  idle_timeout: 'inatividade do canal',
  peer_disconnected: 'uma das pontas desconectou',
  protocol_error: 'mensagem inválida ou falha de protocolo',
  relay_shutdown: 'relay encerrado administrativamente',
}

function formatDateTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export default function App() {
  const consent = useHostConsentStatus()
  const [page, setPage] = useState<Page>('catalog')
  const pageHeading = useRef<HTMLHeadingElement>(null)
  const [relayMounted, setRelayMounted] = useState(false)
  const [url, setUrl] = useState(getApiUrl)
  const [email, setEmail] = useState('')
  const password = useRef<HTMLInputElement>(null)
  const [configured, setConfigured] = useState(false)
  const [credentialExpiresAt, setCredentialExpiresAt] = useState(0)
  const [devices, setDevices] = useState<CatalogDevice[] | null>(null)
  const [selected, setSelected] = useState<CatalogDevice | null>(null)
  const [requestId, setRequestId] = useState('')
  const [audit, setAudit] = useState<SessionRequestAuditEvent[] | null>(null)
  const [busyLabel, setBusyLabel] = useState('')
  const [error, setError] = useState('')
  const busy = busyLabel.length > 0
  const currentPage = pageMetadata[page]

  useEffect(() => { pageHeading.current?.focus() }, [page])

  useEffect(() => {
    if (!configured || credentialExpiresAt <= 0) return
    const expire = () => {
      setBusyLabel('Encerrando sessão expirada…'); setError('')
      void closeRelayIfNative()
        .then(() => setError('A credencial do operador expirou. Entre novamente para continuar.'))
        .catch(() => setError('A credencial expirou e foi removida, mas o fechamento do canal nativo não pôde ser confirmado. Use a ação de parada na bandeja.'))
        .finally(() => {
          configureApi(getApiUrl(), '', 'bearer')
          setConfigured(false); setCredentialExpiresAt(0); setDevices(null); setSelected(null); setAudit(null); setBusyLabel('')
        })
    }
    const remaining = credentialExpiresAt - Date.now()
    if (remaining <= 0) { expire(); return }
    const timer = window.setTimeout(expire, Math.min(remaining, 2_147_483_647))
    return () => window.clearTimeout(timer)
  }, [configured, credentialExpiresAt])

  async function loadCatalog() {
    setBusyLabel('Atualizando catálogo…'); setError(''); setSelected(null); setDevices(null)
    try { setDevices(await listDevices()) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Falha ao consultar catálogo.') }
    finally { setBusyLabel('') }
  }

  async function connect(event: FormEvent) {
    event.preventDefault(); if (busy) return
    const secret = password.current?.value || ''
    if (password.current) password.current.value = ''
    setBusyLabel('Autenticando e carregando catálogo…'); setError(''); setDevices(null); setAudit(null)
    try {
      configureApi(url, '', 'bearer')
      const authenticated = await login(email, secret)
      configureApi(url, authenticated.accessToken, 'bearer')
      setConfigured(true); setCredentialExpiresAt(Date.now() + authenticated.expiresIn * 1000)
      try { setDevices(await listDevices()) }
      catch (reason) { setError(reason instanceof Error ? reason.message : 'Autenticado, mas o catálogo não respondeu.') }
    } catch (reason) {
      configureApi(url, '', 'bearer'); setConfigured(false); setCredentialExpiresAt(0)
      setError(reason instanceof Error ? reason.message : 'Autenticação não concluída.')
    } finally { setBusyLabel('') }
  }

  async function loadAudit(event: FormEvent) {
    event.preventDefault(); setBusyLabel('Consultando auditoria…'); setError(''); setAudit(null)
    try { setAudit(await getSessionRequestAudit(requestId)) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Falha ao consultar auditoria.') }
    finally { setBusyLabel('') }
  }

  async function disconnect() {
    setBusyLabel('Encerrando sessão e canal local…'); setError('')
    try {
      await closeRelayIfNative()
      configureApi(getApiUrl(), '', 'bearer')
      setConfigured(false); setCredentialExpiresAt(0); setDevices(null); setSelected(null); setAudit(null)
    } catch {
      setError('Não foi possível encerrar o canal nativo. O acesso foi mantido para permitir nova tentativa segura.')
    } finally { setBusyLabel('') }
  }

  function navigate(destination: Page) {
    if (destination === 'relay') setRelayMounted(true)
    setPage(destination); setError(''); setSelected(null)
  }

  return <div className="min-h-screen bg-domus-bg md:grid md:grid-cols-[244px_minmax(0,1fr)]">
    <aside className="border-b border-domus-border bg-domus-surface md:sticky md:top-0 md:h-screen md:border-b-0 md:border-r">
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 border-b border-domus-border px-5 py-5">
          <div className="grid size-10 place-items-center rounded-xl bg-domus-accent text-white shadow-sm"><Laptop aria-hidden="true" className="size-5" /></div>
          <div><p className="font-semibold tracking-tight">Domus RemoteDesk</p><p className="text-xs text-domus-muted">Suporte corporativo</p></div>
        </div>
        <nav aria-label="Áreas do aplicativo" className="flex gap-2 overflow-x-auto p-3 md:flex-1 md:flex-col md:overflow-y-auto">
          {pages.map((item) => {
            const Icon = item.icon
            const active = page === item.id
            return <Button key={item.id} type="button" variant="ghost" disabled={busy} aria-current={active ? 'page' : undefined}
              title={item.description}
              className={cn('h-auto min-w-fit justify-start px-3 py-2.5 text-left md:w-full', active && 'bg-domus-accent-soft text-domus-accent hover:bg-domus-accent-soft hover:text-domus-accent')}
              onClick={() => navigate(item.id)}>
              <Icon aria-hidden="true" /><span className="block truncate leading-5">{item.label}</span>
            </Button>
          })}
        </nav>
        <div className="hidden border-t border-domus-border p-4 md:block">
          <div className="flex items-start gap-2 rounded-xl bg-domus-paper p-3 text-xs leading-5 text-domus-muted"><LockKeyhole aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-domus-success" /><span>Captura e controle permanecem bloqueados até consentimento e canal cifrado.</span></div>
          <p className="mt-3 px-1 font-mono text-[11px] text-domus-muted">candidate {APP_VERSION}</p>
        </div>
      </div>
    </aside>

    <div className="min-w-0">
      <header className="sticky top-0 z-20 border-b border-domus-border bg-domus-bg/95 px-5 py-4 backdrop-blur md:px-7">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="min-w-0"><h1 ref={pageHeading} tabIndex={-1} className="truncate rounded text-xl font-semibold tracking-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">{currentPage.label}</h1><p className="truncate text-sm text-domus-muted">{currentPage.description}</p></div>
          <Badge variant={configured ? 'success' : 'neutral'}><CircleDot aria-hidden="true" className="size-3" />{configured ? 'Operador autenticado' : 'Sem sessão do operador'}</Badge>
        </div>
      </header>

      <main aria-busy={busy} className="mx-auto max-w-6xl space-y-5 p-5 md:p-7">
        <section aria-label="Linha de confiança" className="grid gap-3 xl:grid-cols-2"><HostConsentIndicator entries={consent.entries} unavailable={consent.unavailable} /><NativeSessionIndicator /></section>

        {page === 'catalog' && !configured && <Card as="section" aria-labelledby="first-access-title">
          <CardHeader><CardTitle id="first-access-title">Por onde começar?</CardTitle><CardDescription>Escolha o que você vai fazer neste computador. As duas pontas precisam estar preparadas antes da primeira sessão.</CardDescription></CardHeader>
          <CardContent className="grid gap-5 md:grid-cols-2">
            <div className="space-y-3"><h3 className="font-semibold">Vou prestar suporte</h3><p className="text-sm text-domus-muted">No primeiro acesso, prepare sua identidade de operador. Depois, entre abaixo, escolha um computador e solicite autorização.</p><Button type="button" variant="secondary" onClick={() => navigate('operator')}>Preparar meu acesso de operador</Button></div>
            <div className="space-y-3"><h3 className="font-semibold">Vou receber suporte</h3><p className="text-sm text-domus-muted">Use o convite fornecido pelo administrador para vincular este computador. Depois, consulte e decida os pedidos em Consentimento no host.</p><Button type="button" variant="secondary" onClick={() => navigate('pairing')}>Preparar este computador</Button></div>
          </CardContent>
        </Card>}

        {(page === 'catalog' || page === 'audit') && !configured && <Card>
          <CardHeader><div className="flex items-center gap-2"><ShieldCheck aria-hidden="true" className="size-5 text-domus-accent" /><CardTitle>Acesso do operador</CardTitle></div><CardDescription>Entre para consultar somente os dispositivos e pedidos permitidos para sua conta.</CardDescription></CardHeader>
          <CardContent><form onSubmit={connect} className="grid gap-4 md:grid-cols-2">
            <Label htmlFor="api-url">URL da API<Input id="api-url" type="url" required value={url} disabled={busy} onChange={(event) => setUrl(event.target.value)} /></Label>
            <Label htmlFor="api-email">E-mail do operador<Input id="api-email" type="email" autoComplete="username" required maxLength={254} value={email} disabled={busy} onChange={(event) => setEmail(event.target.value)} /></Label>
            <Label htmlFor="api-password">Senha<Input ref={password} id="api-password" type="password" autoComplete="current-password" required maxLength={256} disabled={busy} /></Label>
            <div className="flex items-end"><Button className="w-full md:w-auto" disabled={busy}>{busy ? 'Autenticando…' : 'Entrar e consultar'}</Button></div>
            <p className="text-sm leading-6 text-domus-muted md:col-span-2">O aplicativo não salva sua senha nem mantém o acesso após ser fechado. Para obter uma conta ou recuperar o acesso, fale com o administrador.</p>
          </form></CardContent>
        </Card>}

        {(page === 'catalog' || page === 'audit') && configured && <Alert variant="success" role="status" className="flex flex-wrap items-center justify-between gap-3">
          <span>Operador autenticado; a sessão e qualquer canal local serão encerrados por volta de {new Date(credentialExpiresAt).toLocaleTimeString()}.</span>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void disconnect()}><LogOut aria-hidden="true" /><span>Encerrar sessão e limpar acesso</span></Button>
        </Alert>}
        {error && <Alert role="alert" variant="danger">{error}</Alert>}
        {busy && <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-domus-muted"><RefreshCw aria-hidden="true" className="size-4 animate-spin" />{busyLabel}</div>}

        {page === 'catalog' && <section aria-labelledby="catalog-title" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="catalog-title" className="text-lg font-semibold">Dispositivos cadastrados</h2><p className="text-sm text-domus-muted">Hosts associados às permissões desta conta.</p></div><Button type="button" variant="secondary" disabled={!configured || busy} onClick={() => void loadCatalog()}><RefreshCw aria-hidden="true" /> Atualizar catálogo</Button></div>
          {devices === null && !busy && <Card><CardContent role="status" className="py-10 text-center text-sm text-domus-muted">{configured ? 'Catálogo ainda não carregado. Use Atualizar catálogo para tentar novamente.' : 'Entre com uma conta autorizada para consultar o catálogo real.'}</CardContent></Card>}
          {devices?.length === 0 && <Card><CardContent role="status" className="py-10 text-center text-sm text-domus-muted">Nenhum dispositivo disponível para esta conta. Peça a um administrador para revisar as concessões.</CardContent></Card>}
          <ul className="grid gap-4 lg:grid-cols-2">{devices?.map((device) => <li key={device.id}><Card className="h-full"><CardContent className="flex h-full flex-col gap-4">
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="truncate font-semibold">{device.hostname}</h3><p className="truncate font-mono text-xs text-domus-muted">{device.id}</p></div><Badge variant={device.isOnline ? 'success' : 'neutral'}>{device.isOnline ? 'Online' : 'Offline'}</Badge></div>
            <p className="text-sm text-domus-muted">{device.osName}</p><Button type="button" variant="secondary" className="mt-auto" disabled={busy} onClick={() => setSelected(device)}>Solicitar sessão</Button>
          </CardContent></Card></li>)}</ul>
          {selected && <OperatorSessionRequest key={selected.id} device={selected} onContinue={(id) => { setRequestId(id); setRelayMounted(true); setPage('relay'); setError('') }} />}
        </section>}

        {page === 'audit' && <Card><CardHeader><CardTitle id="audit-title">Auditoria do pedido e transporte</CardTitle><CardDescription>Eventos do servidor não comprovam, sozinhos, início de mídia ou entrada no host.</CardDescription></CardHeader><CardContent className="space-y-5">
          <form onSubmit={loadAudit} className="flex flex-col gap-3 sm:flex-row sm:items-end"><Label htmlFor="request-id" className="flex-1">ID do pedido<Input id="request-id" value={requestId} required onChange={(event) => setRequestId(event.target.value)} /></Label><Button disabled={!configured || busy || !requestId.trim()}>Consultar pedido</Button></form>
          {audit?.length === 0 && <p role="status" className="text-sm text-domus-muted">Nenhum evento registrado para este pedido.</p>}
          {!!audit?.length && <ol className="divide-y divide-domus-border rounded-xl border border-domus-border">{audit.map((event) => <li key={event.id} className="grid gap-1 px-4 py-3 text-sm sm:grid-cols-[190px_1fr]"><time dateTime={event.createdAt} title={event.createdAt} className="text-xs text-domus-muted">{formatDateTime(event.createdAt)}</time><span>{event.action} ({event.actor}){event.reason ? ` — motivo: ${closeReasonLabels[event.reason]}` : ''}</span></li>)}</ol>}
        </CardContent></Card>}

        {page === 'preview' && <LocalPreview />}
        {page === 'pairing' && <AgentPairing />}
        {page === 'host' && <HostConsent entries={consent.entries} onUpdate={consent.setEntries} />}
        {relayMounted && <div hidden={page !== 'relay'}><RelayPanel operatorRequestId={requestId} /></div>}
        {page === 'operator' && <OperatorIdentity />}
      </main>
    </div>
  </div>
}
