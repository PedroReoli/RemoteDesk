import { useState, type FormEvent } from 'react'
import { configureApi, getApiUrl, listDevices, getSessionRequestAudit, type CatalogDevice, type SessionRequestAuditEvent } from './services/apiClient'
import { LocalPreview } from './components/LocalPreview'
import { AgentPairing } from './components/AgentPairing'
import { RelayPanel } from './components/RelayPanel'
import { OperatorIdentity } from './components/OperatorIdentity'
import { NativeSessionIndicator } from './components/NativeSessionIndicator'
import { HostConsent, HostConsentIndicator, useHostConsentStatus } from './components/HostConsent'



function DeviceCommands({ device }: { device: CatalogDevice }) {
  return <section aria-label="Comandos do dispositivo" className="space-y-4">
    <h2 className="text-xl font-bold">{device.hostname} · {device.id}</h2>
    <p role="status">Sessões e comandos remotos bloqueados até consentimento e transporte seguros estarem integrados.</p>
  </section>
}
export default function App() {
  const consent = useHostConsentStatus()
  const [page, setPage] = useState<'catalog' | 'audit' | 'preview' | 'pairing' | 'host' | 'relay' | 'operator'>('catalog')
  const [url, setUrl] = useState(getApiUrl)
  const [secret, setSecret] = useState('')
  const [method, setMethod] = useState<'bearer' | 'apiKey'>('bearer')
  const [configured, setConfigured] = useState(false)
  const [devices, setDevices] = useState<CatalogDevice[] | null>(null)
  const [selected, setSelected] = useState<CatalogDevice | null>(null)
  const [requestId, setRequestId] = useState('')
  const [audit, setAudit] = useState<SessionRequestAuditEvent[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function loadCatalog() {
    setBusy(true); setError(''); setSelected(null); setDevices(null)
    try { setDevices(await listDevices()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Falha ao consultar catálogo.') }
    finally { setBusy(false) }
  }
  async function connect(e: FormEvent) {
    e.preventDefault()
    try {
      configureApi(url, secret, method)
      setSecret(''); setConfigured(true); setAudit(null)
      await loadCatalog()
    } catch (e) { setError(e instanceof Error ? e.message : 'Configuração inválida.') }
  }
  async function loadAudit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setAudit(null)
    try { setAudit(await getSessionRequestAudit(requestId)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Falha ao consultar auditoria.') }
    finally { setBusy(false) }
  }
  function disconnect() {
    configureApi(getApiUrl(), '', 'bearer')
    setConfigured(false); setDevices(null); setSelected(null); setAudit(null); setError(''); setSecret('')
  }

  return <div className="min-h-screen bg-domus-bg text-domus-ink">
    <header className="border-b border-domus-border bg-domus-surface p-5">
      <h1 className="text-2xl font-bold">Domus RemoteDesk</h1>
      <p className="text-domus-muted">Catálogo de suporte, auditoria e diagnóstico local</p>
      <HostConsentIndicator entries={consent.entries} unavailable={consent.unavailable} />
      <NativeSessionIndicator />
    </header>
    <main className="mx-auto max-w-6xl space-y-6 p-5">
      <nav aria-label="Áreas do aplicativo" className="flex flex-wrap gap-3">
        {([{ id: 'catalog', label: 'Dispositivos' }, { id: 'audit', label: 'Auditoria' }, { id: 'preview', label: 'Captura local' }, { id: 'pairing', label: 'Pareamento' }, { id: 'host', label: 'Consentimento no host' }, { id: 'relay', label: 'Relay TLS' }, { id: 'operator', label: 'Identidade do operador' }] as const).map((item) =>
          <button key={item.id} disabled={busy} aria-current={page === item.id ? 'page' : undefined}
            onClick={() => { setPage(item.id); setError(''); setSelected(null) }}>{item.label}</button>)}
      </nav>
      {(page === 'catalog' || page === 'audit') && <form onSubmit={connect} className="grid gap-3 rounded-xl border border-domus-border bg-domus-surface p-4 md:grid-cols-2">
        <label htmlFor="api-url">URL da API<input id="api-url" type="url" required value={url} disabled={busy} onChange={(e) => setUrl(e.target.value)} /></label>
        <label htmlFor="auth-method">Autenticação<select id="auth-method" value={method} disabled={busy} onChange={(e) => setMethod(e.target.value as typeof method)}>
          <option value="bearer">Token Bearer</option><option value="apiKey">Chave de API</option>
        </select></label>
        <label htmlFor="api-secret">Credencial<input id="api-secret" type="password" autoComplete="off" required value={secret} disabled={busy} onChange={(e) => setSecret(e.target.value)} /></label>
        <div className="flex items-end gap-3"><button disabled={busy}>Aplicar e consultar</button>
          {configured && <button type="button" disabled={busy} onClick={disconnect}>Limpar acesso</button>}</div>
        <p className="text-sm text-domus-muted md:col-span-2">Credencial mantida apenas na memória até limpar o acesso ou fechar o app. Use uma credencial emitida pela sua API.</p>
      </form>}
      {error && <p role="alert" className="rounded-lg border border-domus-danger p-3">{error}</p>}
      {busy && <p role="status">Consultando API…</p>}
      {page === 'catalog' && <section aria-labelledby="catalog-title" className="space-y-4">
        <div className="flex items-center justify-between"><h2 id="catalog-title" className="text-xl font-bold">Dispositivos cadastrados</h2>
          <button disabled={!configured || busy} onClick={() => void loadCatalog()}>Atualizar catálogo</button></div>
        {devices === null && !busy && <p>Configure o acesso para consultar o catálogo real.</p>}
        {devices?.length === 0 && <p role="status">Nenhum dispositivo cadastrado.</p>}
        <ul className="grid gap-3 md:grid-cols-2">{devices?.map((d) => <li key={d.id} className="rounded-xl border border-domus-border bg-domus-surface p-4">
          <h3 className="font-bold">{d.hostname}</h3><p>{d.id} · {d.osName}</p>
          <p className="text-sm text-domus-muted">Último status informado: {d.isOnline ? 'online' : 'offline'}</p>
          <button disabled={busy} onClick={() => setSelected(d)}>Abrir bridge MCP</button>
        </li>)}</ul>
        {selected && <DeviceCommands key={selected.id} device={selected} />}
      </section>}
      {page === 'audit' && <section className="space-y-4" aria-labelledby="audit-title">
        <h2 id="audit-title" className="text-xl font-bold">Auditoria de solicitações</h2>
        <p className="text-domus-muted">Consulte os eventos dos seus pedidos com um token Bearer de operador.</p>
        <form onSubmit={loadAudit} className="flex flex-wrap items-end gap-3">
          <label htmlFor="request-id">ID do pedido<input id="request-id" value={requestId} required onChange={(e) => setRequestId(e.target.value)} /></label>
          <button disabled={!configured || busy || !requestId.trim()}>Consultar pedido</button>
        </form>
        {audit?.length === 0 && <p>Nenhum evento registrado.</p>}
        {!!audit?.length && <ol>{audit.map((event) => <li key={event.id}>{event.createdAt} — {event.action} ({event.actor})</li>)}</ol>}
      </section>}
      {page === 'preview' && <LocalPreview />}
      {page === 'pairing' && <AgentPairing />}
      {page === 'host' && <HostConsent entries={consent.entries} onUpdate={consent.setEntries} />}
      {page === 'relay' && <RelayPanel />}
      {page === 'operator' && <OperatorIdentity />}
    </main>
  </div>
}
