import { ConfirmAction } from './ui/confirm-action'
import { SupportComputer } from './SupportComputer'
import { useEffect, useState } from 'react'
import { ClipboardCheck, RefreshCw, ShieldAlert, UserCheck } from 'lucide-react'
import { hasNativeAgent } from '../services/agentPairing'
import { hostConsentStatus, listHostRequests, reviewHostRequest, revokeHostRequest, reconcileHostRevocations, type HostEntry } from '../services/hostConsent'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'

export function useHostConsentStatus() {
  const [entries, setEntries] = useState<HostEntry[]>([])
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    if (!hasNativeAgent()) return
    let mounted = true
    let pending = false
    let lastJson = '[]'
    const refresh = async () => {
      if (pending) return
      pending = true
      try {
        const rows = await hostConsentStatus()
        if (mounted) {
          const nextJson = JSON.stringify(rows)
          if (nextJson !== lastJson) { lastJson = nextJson; setEntries(rows) }
          setUnavailable(false)
        }
      } catch {
        if (mounted) {
          setUnavailable(true)
          if (lastJson !== '[]') { lastJson = '[]'; setEntries([]) }
        }
      }
      finally { pending = false }
    }
    void refresh()
    // Reads native memory only. No API requests or background approval.
    const timer = window.setInterval(() => void refresh(), 2000)
    return () => { mounted = false; window.clearInterval(timer) }
  }, [])
  return { entries, setEntries, unavailable }
}

export function HostConsentIndicator({ entries, unavailable }: { entries: HostEntry[]; unavailable: boolean }) {
  const approved = entries.filter((entry) => entry.localStatus === 'APPROVED_TRANSPORT_BLOCKED').length
  const unsynced = entries.filter((entry) => ['LOCAL_REVOKED_SYNC_PENDING', 'LOCAL_DENIED_SYNC_PENDING'].includes(entry.localStatus)).length
  return <Alert role="status" variant={unavailable || unsynced > 0 ? 'warning' : 'info'} className="flex min-h-[72px] items-start gap-3">
    {unavailable || unsynced > 0 ? <ShieldAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-domus-warning" /> : <ClipboardCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-domus-accent" />}
    <span className="min-w-0"><span className="flex flex-wrap items-center gap-2 font-semibold">Consentimento do host {approved > 0 && <Badge variant="warning">{approved} bloqueado</Badge>}{unsynced > 0 && <Badge variant="danger">{unsynced} pendente</Badge>}</span>
      <span className="mt-0.5 block text-domus-muted">Aprovar um pedido não inicia compartilhamento. Consulte o indicador nativo para o estado da sessão.
        {approved > 0 && ` ${approved} aprovação(ões) ainda exige(m) autorização do monitor.`}
        {unsynced > 0 && ` ${unsynced} recusa(s)/revogação(ões) aplicada(s) localmente, sem confirmação da API.`}
        {unavailable && ' Estado de consentimento local indisponível.'}
      </span>
    </span>
  </Alert>
}

const statusPresentation: Record<string, { label: string; variant: 'neutral' | 'success' | 'warning' | 'danger' }> = {
  PENDING: { label: 'Aguardando revisão local', variant: 'warning' },
  APPROVED_TRANSPORT_BLOCKED: { label: 'Aprovado; monitor ainda bloqueado', variant: 'warning' },
  DENIED: { label: 'Recusado', variant: 'danger' },
  REVOKED: { label: 'Revogação confirmada', variant: 'danger' },
  LOCAL_REVOKED_SYNC_PENDING: { label: 'Bloqueado localmente; sincronização pendente', variant: 'danger' },
  LOCAL_DENIED_SYNC_PENDING: { label: 'Recusado localmente; confirmação pendente', variant: 'danger' },
  EXPIRED_BLOCKED: { label: 'Expirado e bloqueado', variant: 'neutral' },
  IDENTITY_UNVERIFIED_BLOCKED: { label: 'Identidade não verificada; bloqueado', variant: 'danger' },
  UNKNOWN_BLOCKED: { label: 'Estado remoto não confirmado; bloqueado', variant: 'danger' },
}

function formatExpiration(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export function HostConsent({ entries, onUpdate }: { entries: HostEntry[]; onUpdate: (rows: HostEntry[]) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revoking, setRevoking] = useState<string[]>([])
  const native = hasNativeAgent()
  const firstPending = entries.find(entry => entry.localStatus === 'PENDING')
  const ordered = [...entries.filter(entry => entry.localStatus === 'PENDING'), ...entries.filter(entry => entry.localStatus !== 'PENDING')]
  async function run(task: () => Promise<HostEntry[]>) {
    if (busy) return
    setBusy(true); setError('')
    try { onUpdate(await task()) }
    catch (e) { setError(typeof e === 'string' ? e : e instanceof Error ? e.message : 'Operação não confirmada. Acesso remoto bloqueado.') }
    finally { setBusy(false) }
  }
  async function revoke(id: string) {
    if (revoking.includes(id)) return
    setRevoking((ids) => [...ids, id]); setError('')
    try { onUpdate(await revokeHostRequest(id)) }
    catch (e) { setError(typeof e === 'string' ? e : e instanceof Error ? e.message : 'Não foi possível confirmar a revogação.') }
    finally { setRevoking((ids) => ids.filter((value) => value !== id)) }
  }
  return <Card as="section" aria-labelledby="host-consent-title">
    <CardHeader>
      <CardTitle id="host-consent-title">{firstPending ? 'Precisa da sua decisão' : 'Pedidos de suporte neste computador'}</CardTitle>
      <CardDescription>Confira quem pediu, a permissão e o prazo. A decisão é confirmada na janela do Windows.</CardDescription>
      <details className="text-sm text-domus-muted">
        <summary className="w-fit cursor-pointer">Opções de recuperação</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!native || busy} onClick={() => void run(listHostRequests)}><RefreshCw aria-hidden="true" />Consultar pedidos na API</Button>
          <Button size="sm" variant="ghost" disabled={!native || busy} onClick={() => void run(reconcileHostRevocations)}>Reconciliar bloqueios persistentes</Button>
        </div>
      </details>
    </CardHeader>
    <CardContent className="space-y-3">
    {!native && <Alert role="status" variant="warning">Este fluxo exige o aplicativo Windows instalado.</Alert>}
    {busy && <p role="status" className="text-xs">Aguardando consulta ou decisão na janela nativa…</p>}
    {error && <p role="alert">{error}</p>}
    {entries.length === 0 && <div className="grid justify-items-center gap-3 py-7 text-center">
      <SupportComputer label="Este computador" />
      <p className="text-sm text-domus-muted">Nenhum pedido pendente. Novos pedidos aparecem aqui automaticamente.</p>
    </div>}
    <ul className="space-y-3">{ordered.map((entry) => {
      const presentation = statusPresentation[entry.localStatus] ?? { label: 'Estado desconhecido; bloqueado', variant: 'danger' as const }
      return <li key={entry.request.id} className="space-y-3 rounded-xl border border-domus-border bg-domus-paper/60 p-4 transition-colors hover:border-domus-accent/40 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <UserCheck className="size-4 text-domus-accent" />
          <h3 className="text-base font-semibold">Pedido de suporte</h3>
        </div>
        <Badge role="status" variant={presentation.variant}>{presentation.label}</Badge>
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-domus-muted">Prestador</dt><dd className="break-all font-semibold">{entry.request.operatorId}</dd></div>
        <div><dt className="text-domus-muted">Permissão solicitada</dt><dd className="font-semibold text-domus-ink">{entry.request.scope === 'CONTROL' ? 'Controle de mouse e teclado' : 'Visualização de tela'}</dd></div>
        <div><dt className="text-domus-muted">Válido até</dt><dd className="font-medium tabular-nums text-domus-ink"><time dateTime={entry.request.expiresAt} title={entry.request.expiresAt}>{formatExpiration(entry.request.expiresAt)}</time></dd></div>
      </dl>
      <p className="text-xs text-domus-muted">{entry.message}</p>
      <div className="flex flex-wrap gap-2.5">
        {entry.localStatus === 'PENDING' && <Button id={entry === firstPending ? 'tutorial-review-request' : undefined} disabled={busy || !native} onClick={() => void run(() => reviewHostRequest(entry.request.id))}>Revisar pedido</Button>}
        <ConfirmAction heading="Revogar pedido?" consequence="O RemoteDesk bloqueará o pedido localmente e solicitará a revogação na API. Para retomar, a pessoa atendida precisará revisar um novo pedido." size="sm" variant="danger" disabled={!native || revoking.includes(entry.request.id) || ['DENIED', 'REVOKED', 'EXPIRED_BLOCKED'].includes(entry.localStatus)} onConfirm={() => void revoke(entry.request.id)}>
          {revoking.includes(entry.request.id) ? 'Sincronizando revogação…' : ['LOCAL_REVOKED_SYNC_PENDING', 'LOCAL_DENIED_SYNC_PENDING'].includes(entry.localStatus) ? 'Tentar sincronizar revogação' : 'Encerrar e revogar pedido'}
        </ConfirmAction>
      </div>
      <details className="text-xs text-domus-muted"><summary className="cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent font-medium">Identificadores técnicos</summary><dl className="mt-1.5 grid gap-2 sm:grid-cols-2"><div><dt>Dispositivo</dt><dd className="break-all font-mono text-domus-ink">{entry.request.deviceId}</dd></div><div><dt>ID do pedido</dt><dd className="break-all font-mono text-domus-ink">{entry.request.id}</dd></div></dl></details>
    </li>})}</ul>
    </CardContent>
  </Card>
}
