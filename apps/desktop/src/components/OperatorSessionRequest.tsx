import { ConfirmAction } from './ui/confirm-action'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createSessionRequest, getSessionRequest, revokeSessionRequest, type CatalogDevice, type SessionRequest } from '../services/apiClient'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Label } from './ui/label'
import { Select } from './ui/select'

const scopeLabels: Record<SessionRequest['scope'], string> = {
  VIEW: 'Somente visualização',
  CONTROL: 'Visualização e controle',
}
const statusPresentation: Record<SessionRequest['status'], {
  label: string
  variant: 'neutral' | 'success' | 'warning' | 'danger'
}> = {
  PENDING: { label: 'Aguardando decisão', variant: 'warning' },
  APPROVED: { label: 'Aprovado', variant: 'success' },
  DENIED: { label: 'Recusado', variant: 'danger' },
  REVOKED: { label: 'Revogado', variant: 'danger' },
  EXPIRED: { label: 'Expirado', variant: 'neutral' },
}

function formatExpiration(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export function OperatorSessionRequest({ device, onContinue }: {
  device: CatalogDevice
  onContinue: (requestId: string) => void
}) {
  const [scope, setScope] = useState<'VIEW' | 'CONTROL'>('VIEW')
  const [request, setRequest] = useState<SessionRequest | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [clockNow, setClockNow] = useState(() => Date.now())
  const attempt = useRef<{ deviceId: string; scope: 'VIEW' | 'CONTROL'; key: string } | null>(null)
  const deadline = request ? Date.parse(request.expiresAt) : Number.NaN
  const activeStatus = request?.status === 'PENDING' || request?.status === 'APPROVED'
  const expiredByClock = !!request && activeStatus && (!Number.isFinite(deadline) || deadline <= clockNow)
  const status: SessionRequest['status'] | undefined = expiredByClock ? 'EXPIRED' : request?.status

  useEffect(() => {
    if (!request || !activeStatus || !Number.isFinite(deadline)) return
    const remaining = deadline - Date.now()
    if (remaining <= 0) return
    const timer = window.setTimeout(() => setClockNow(Date.now()), Math.min(remaining + 1, 2_147_483_647))
    return () => window.clearTimeout(timer)
  }, [request, activeStatus, deadline])

  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return
    const current = attempt.current?.deviceId === device.id && attempt.current.scope === scope
      ? attempt.current
      : { deviceId: device.id, scope, key: crypto.randomUUID() }
    attempt.current = current; setBusy(true); setError(''); setRequest(null)
    try {
      const created = await createSessionRequest(device.id, scope, current.key)
      attempt.current = null; setRequest(created)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Pedido não criado.')
    } finally { setBusy(false) }
  }

  async function refresh() {
    if (!request || busy) return
    setBusy(true); setError('')
    try { setRequest(await getSessionRequest(request.id)) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Decisão não consultada.') }
    finally { setBusy(false) }
  }

  async function revoke() {
    if (!request || busy) return
    setBusy(true); setError('')
    try { setRequest(await revokeSessionRequest(request.id)) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Pedido não revogado.') }
    finally { setBusy(false) }
  }

  return <Card as="section" aria-label="Solicitação de sessão" className="border-domus-accent/30">
    <CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle as="h3">{device.hostname}</CardTitle><Badge variant="info">Nova sessão</Badge></div><CardDescription className="font-mono text-xs">{device.id}</CardDescription></CardHeader>
    <CardContent className="space-y-4"><p className="text-sm text-domus-muted">O pedido dura até dois minutos e não inicia tela ou controle sem handshake e autorização local do monitor.</p>
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <Label>Ação solicitada<Select aria-label="Ação solicitada" value={scope} disabled={busy} onChange={event => { setScope(event.target.value as typeof scope); setRequest(null); setError('') }}>
        <option value="VIEW">Somente visualização</option><option value="CONTROL">Visualização e controle</option>
      </Select></Label>
      <Button disabled={busy}>{busy ? 'Solicitando…' : 'Solicitar consentimento'}</Button>
    </form>
    {error && <Alert role="alert" variant="danger">{error} {request ? 'Confirme o estado antes de prosseguir.' : 'Uma repetição usa a mesma chave idempotente enquanto dispositivo e ação não mudarem.'}</Alert>}
    {request && status && <div role="status" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-domus-border bg-domus-paper p-3">
        <div className="min-w-0"><p className="text-xs text-domus-muted">Pedido</p><p className="break-all font-mono text-xs">{request.id}</p></div>
        <div className="flex flex-wrap gap-2"><Badge variant="info">{scopeLabels[request.scope]}</Badge><Badge variant={statusPresentation[status].variant}>{statusPresentation[status].label}</Badge></div>
      </div>
      <p className="text-sm text-domus-muted">Válido até <time dateTime={request.expiresAt} title={request.expiresAt}>{formatExpiration(request.expiresAt)}</time>.</p>
      {status === 'PENDING' && <p>Aguarde a decisão explícita no computador atendido. O relay permanece bloqueado até a API confirmar a aprovação.</p>}
      {status === 'APPROVED' && <p>A API registrou a decisão do agente. O host ainda exigirá consentimento local separado para compartilhar um monitor.</p>}
      {status === 'EXPIRED' && expiredByClock && <p>O prazo informado pela API venceu neste computador. O relay foi bloqueado sem depender de uma nova chamada.</p>}
      {status && ['DENIED', 'REVOKED', 'EXPIRED'].includes(status) && <p>Este pedido está encerrado. Crie outro pedido para uma nova tentativa.</p>}
      <div className="flex flex-wrap gap-3">
        {status === 'APPROVED' && <Button onClick={() => onContinue(request.id)}>Continuar para Relay TLS</Button>}
        {(status === 'PENDING' || status === 'APPROVED') && <>
          <Button variant="secondary" disabled={busy} onClick={() => void refresh()}>{busy ? 'Consultando…' : 'Atualizar decisão'}</Button>
          <ConfirmAction variant="danger" disabled={busy} heading="Revogar pedido?" consequence="Este pedido deixará de aceitar conexões. Solicite um novo pedido para voltar a conectar." onConfirm={() => void revoke()}>Revogar pedido</ConfirmAction>
        </>}
      </div>
    </div>}
    </CardContent>
  </Card>
}
