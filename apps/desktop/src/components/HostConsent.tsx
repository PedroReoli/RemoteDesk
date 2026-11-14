import { useEffect, useState } from 'react'
import { ClipboardCheck, RefreshCw, ShieldAlert } from 'lucide-react'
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
    const refresh = async () => {
      if (pending) return
      pending = true
      try {
        const rows = await hostConsentStatus()
        if (mounted) { setEntries(rows); setUnavailable(false) }
      } catch { if (mounted) { setUnavailable(true); setEntries([]) } }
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

const labels: Record<string, string> = {
  PENDING: 'Aguardando revisão local', APPROVED_TRANSPORT_BLOCKED: 'Aprovação registrada; monitor exige autorização nativa adicional',
  DENIED: 'Recusado', REVOKED: 'Revogação confirmada', LOCAL_REVOKED_SYNC_PENDING: 'Bloqueado localmente; sincronização pendente',
  LOCAL_DENIED_SYNC_PENDING: 'Recusado localmente; confirmação da API pendente',
  EXPIRED_BLOCKED: 'Pedido expirado; bloqueado', IDENTITY_UNVERIFIED_BLOCKED: 'Identidade precisa de nova verificação; bloqueado',
  UNKNOWN_BLOCKED: 'Estado remoto não confirmado; bloqueado',
}
export function HostConsent({ entries, onUpdate }: { entries: HostEntry[]; onUpdate: (rows: HostEntry[]) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revoking, setRevoking] = useState<string[]>([])
  const native = hasNativeAgent()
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
    <CardHeader><CardTitle id="host-consent-title">Pedidos de suporte neste computador</CardTitle><CardDescription>Confira operador, ação e validade antes de decidir no diálogo protegido do Windows. Aprovar não inicia transporte.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
    {!native && <Alert role="status" variant="warning">Este fluxo exige o aplicativo Windows instalado.</Alert>}
    <div className="flex flex-wrap gap-3"><Button disabled={!native || busy} onClick={() => void run(listHostRequests)}><RefreshCw aria-hidden="true" />Consultar pedidos na API</Button>
    <Button variant="secondary" disabled={!native || busy} onClick={() => void run(reconcileHostRevocations)}>Reconciliar bloqueios persistentes</Button></div>
    {busy && <p role="status">Aguardando consulta ou decisão na janela nativa…</p>}
    {error && <p role="alert">{error}</p>}
    {entries.length === 0 && <p>Nenhum pedido carregado na memória local. Consulte a API para verificar pendências.</p>}
    <ul className="space-y-3">{entries.map((entry) => <li key={entry.request.id} className="space-y-2 rounded-xl border border-domus-border bg-domus-surface p-4">
      <h3 className="font-bold">Operador (ID): {entry.request.operatorId}</h3>
      <p>Dispositivo: {entry.request.deviceId} · Ação: {entry.request.scope === 'CONTROL' ? 'Controle de mouse e teclado' : 'Visualização de tela'}</p>
      <p>Pedido: {entry.request.id} · Válido até: {entry.request.expiresAt}</p>
      <p role="status">{labels[entry.localStatus] || 'Estado desconhecido; bloqueado'}</p><p>{entry.message}</p>
      <div className="flex flex-wrap gap-3">
        <Button disabled={busy || !native || entry.localStatus !== 'PENDING'} onClick={() => void run(() => reviewHostRequest(entry.request.id))}>Revisar na janela nativa</Button>
        <Button variant="danger" disabled={!native || revoking.includes(entry.request.id) || ['DENIED', 'REVOKED', 'EXPIRED_BLOCKED'].includes(entry.localStatus)} onClick={() => void revoke(entry.request.id)}>
          {revoking.includes(entry.request.id) ? 'Sincronizando revogação…' : ['LOCAL_REVOKED_SYNC_PENDING', 'LOCAL_DENIED_SYNC_PENDING'].includes(entry.localStatus) ? 'Tentar sincronizar revogação' : 'Encerrar e revogar pedido'}
        </Button>
      </div>
    </li>)}</ul>
    <p className="text-sm text-domus-muted">Recusas e revogações persistem neste usuário Windows. Reconcilie os bloqueios com a API antes de reconectar; reabrir o app nunca restaura uma aprovação. O relay não libera compartilhamento sozinho: a ponte cifrada exige handshake, prova de vida e uma autorização nativa adicional do monitor.</p>
    </CardContent>
  </Card>
}
