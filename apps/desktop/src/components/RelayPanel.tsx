import { ConfirmAction } from './ui/confirm-action'
import { useEffect, useState, type FormEvent } from 'react'
import { hasNativeAgent } from '../services/agentPairing'
import { getApiUrl, getBearerToken, revokeSessionRequest } from '../services/apiClient'
import { NativeSessionPanel } from './NativeSessionPanel'
import { connectAgentMutualRelay, connectOperatorMutualRelay, relayStatus, closeRelay, sendRelaySignal, type RelayStatus } from '../services/relay'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Select } from './ui/select'

const relayStatePresentation: Record<RelayStatus['state'], { label: string; variant: 'neutral' | 'success' | 'warning' | 'danger' | 'info' }> = {
  connecting: { label: 'Conectando', variant: 'info' },
  handshaking: { label: 'Verificando identidades', variant: 'warning' },
  ready: { label: 'Pronto', variant: 'success' },
  closing: { label: 'Encerrando', variant: 'warning' },
  closed: { label: 'Encerrado', variant: 'neutral' },
  error: { label: 'Falha', variant: 'danger' },
}

const relayRoleLabel: Record<string, string> = {
  agent: 'Agente / host',
  operator: 'Operador',
}

const relayScopeLabel: Record<string, string> = {
  VIEW: 'Somente visualização',
  CONTROL: 'Visualização e controle',
}

function present(value: string, labels: Record<string, string>) {
  return labels[value] || value || 'Não informado'
}

export function RelayPanel({ operatorRequestId = '' }: { operatorRequestId?: string }) {
  const [role, setRole] = useState<'agent' | 'operator'>('agent')
  const [requestId, setRequestId] = useState('')
  const [port, setPort] = useState(3002)
  const [status, setStatus] = useState<RelayStatus | null>(null)
  const [statusUnavailable, setStatusUnavailable] = useState(false)
  const [kind, setKind] = useState('ice')
  const [payload, setPayload] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [peerPublicKey, setPeerPublicKey] = useState('')
  const native = hasNativeAgent()
  const active = status && !['closed', 'error'].includes(status.state)
  useEffect(() => {
    if (operatorRequestId && !active) { setRole('operator'); setRequestId(operatorRequestId) }
  }, [operatorRequestId, active])
  useEffect(() => {
    if (!native) return
    let mounted = true; let pending = false
    const poll = async () => {
      if (pending) return
      pending = true
      try { const value = await relayStatus(); if (mounted) { setStatus(value); setStatusUnavailable(false) } }
      catch { if (mounted) setStatusUnavailable(true) }
      finally { pending = false }
    }
    void poll(); const timer = window.setInterval(() => void poll(), 1000)
    return () => { mounted = false; window.clearInterval(timer) }
  }, [native])
  async function connect(e: FormEvent) {
    e.preventDefault(); if (busy || statusUnavailable || active || !native) return
    const secret = role === 'operator' ? getBearerToken() : ''
    if (role === 'operator' && !secret) { setError('Autentique o operador nas abas Dispositivos ou Auditoria antes de conectar.'); return }
    setBusy(true); setError('')
    try { setStatus(role === 'agent'
      ? await connectAgentMutualRelay(requestId.trim(), port, peerPublicKey.trim())
      : await connectOperatorMutualRelay(getApiUrl(), requestId.trim(), secret, port, peerPublicKey.trim())) }
    catch (e) { setError(typeof e === 'string' ? e : e instanceof Error ? e.message : 'Sinalização não conectada.') }
    finally { setBusy(false) }
  }
  async function revokeOperatorRequest() {
    if (busy || role !== 'operator' || !requestId.trim()) return
    if (!getBearerToken()) { setError('A credencial do operador não está disponível para revogar o pedido.'); return }
    setBusy(true); setError(''); setNotice('')
    let localCloseFailed = false
    if (native) {
      try { setStatus(await closeRelay()); setStatusUnavailable(false) }
      catch { localCloseFailed = true }
    }
    try {
      const revoked = await revokeSessionRequest(requestId)
      setNotice(`Pedido ${revoked.id} revogado na API. O servidor bloqueará novas conexões e revalidará os canais existentes.`)
      if (localCloseFailed) setError('O pedido foi revogado na API, mas o fechamento do canal nativo local não pôde ser confirmado.')
    } catch (reason) {
      const remoteError = reason instanceof Error ? reason.message : 'Pedido não revogado na API.'
      setError(localCloseFailed ? `Fechamento local não confirmado. ${remoteError}` : remoteError)
    } finally { setBusy(false) }
  }
  return <Card as="section" aria-labelledby="relay-title">
    <CardHeader><CardTitle id="relay-title">Relay TLS e sessão experimental</CardTitle><CardDescription>Certificado e hostname são validados pelo Windows. A prova mútua, o pedido aprovado e a autorização local do monitor continuam obrigatórios.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
    <Alert variant="info">Agente: exige pedido aprovado nesta execução e identidade válida. Operador: exige JWT e pedido próprio aprovado. O relay usa somente o hostname da API e a porta informada.</Alert>
    {!native && <Alert role="status" variant="warning">Abra o aplicativo Windows para conectar o relay nativo.</Alert>}
    <form onSubmit={connect} className="grid gap-3 md:grid-cols-2">
      <Label>Papel local<Select aria-label="Papel local" value={role} disabled={!!active || busy} onChange={(e) => { setRole(e.target.value as typeof role); setKind('ice') }}><option value="agent">Agente / host</option><option value="operator">Operador</option></Select></Label>
      <Label>ID do pedido aprovado<Input aria-label="ID do pedido aprovado" required maxLength={128} value={requestId} disabled={!!active || busy} onChange={(e) => setRequestId(e.target.value)} /></Label>
      <Label>Porta TCP/TLS<Input aria-label="Porta TCP/TLS" type="number" min={1} max={65535} required value={port} disabled={!!active || busy} onChange={(e) => setPort(Number(e.target.value))} /></Label>
      {role === 'operator' && <p className="md:col-span-2">Usará a credencial em memória da API {getApiUrl()}. O JWT não é exibido nem solicitado novamente.</p>}
      <p className="md:col-span-2">Handshake mútuo obrigatório: a identidade remota deve ser conferida por canal independente.</p>
      <Label className="md:col-span-2">Chave Ed25519 pública remota SPKI DER base64url<Input aria-label="Chave pública remota" value={peerPublicKey} required maxLength={59} minLength={59} disabled={!!active || busy} onChange={e => setPeerPublicKey(e.target.value)} /></Label><p className="md:col-span-2">Obtenha esta chave da outra ponta por canal autenticado independente. Confira seu fingerprint na janela Windows. Ambas as pontas precisam de identidade cadastrada. A confirmação do relay sozinha não autoriza compartilhamento: o host ainda precisa autorizar o monitor no diálogo Windows.</p>
      <Button disabled={!native || !!active || busy || statusUnavailable}>Conectar sinalização</Button>
    </form>
    <Button variant="secondary" disabled={!native || (!active && !statusUnavailable)} onClick={() => { void closeRelay().then((value) => { setStatus(value); setStatusUnavailable(false) }).catch(() => setError('Falha ao solicitar fechamento nativo.')) }}>Fechar canal local</Button>
    {role === 'operator' && <ConfirmAction variant="danger" disabled={busy || !requestId.trim()} heading="Revogar pedido na API?" consequence="O servidor bloqueará novas conexões desse pedido e revalidará os canais existentes." onConfirm={() => void revokeOperatorRequest()}>Revogar pedido na API</ConfirmAction>}
    {statusUnavailable && <Alert role="alert" variant="danger">Estado nativo de sinalização indisponível. Envio e reconexão bloqueados até nova confirmação. Você pode solicitar o fechamento local.</Alert>}
    {status && <div role="status" className="space-y-3 rounded-xl border border-domus-border p-4">
      {statusUnavailable && <p>Último estado conhecido, sem confirmação atual:</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-domus-ink">Canal de sinalização</p>
        <Badge variant={relayStatePresentation[status.state].variant}>{relayStatePresentation[status.state].label}</Badge>
      </div>
      {status.message && <p>{status.message}</p>}
      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><dt className="text-domus-muted">Papel local</dt><dd className="font-medium text-domus-ink">{present(status.role, relayRoleLabel)}</dd></div>
        <div><dt className="text-domus-muted">Permissão</dt><dd className="font-medium text-domus-ink">{present(status.scope, relayScopeLabel)}</dd></div>
        <div><dt className="text-domus-muted">Pedido</dt><dd className="break-all font-medium text-domus-ink">{status.requestId || 'Não informado'}</dd></div>
        <div><dt className="text-domus-muted">Destino</dt><dd className="break-all font-medium text-domus-ink">{status.host ? `${status.host}:${status.port}` : 'Não informado'}</dd></div>
        <div><dt className="text-domus-muted">Agente</dt><dd className="break-all font-medium text-domus-ink">{status.deviceId || 'Não informado'}</dd></div>
        <div><dt className="text-domus-muted">Operador</dt><dd className="break-all font-medium text-domus-ink">{status.operatorId || 'Não informado'}</dd></div>
        <div><dt className="text-domus-muted">Sinais recebidos</dt><dd className="font-medium text-domus-ink">{status.received}</dd></div>
        <div><dt className="text-domus-muted">Último tipo técnico</dt><dd className="font-medium text-domus-ink">{status.lastKind || 'Nenhum'}</dd></div>
      </dl>
      {status.role === 'agent' && (status.sentFrames !== undefined || status.droppedFrames !== undefined || status.sentBytes !== undefined) && <p>
        Mídia do host: {status.sentFrames ?? 0} quadro(s) enviado(s) · {status.droppedFrames ?? 0} descartado(s) por backpressure · {((status.sentBytes ?? 0) / 1024).toFixed(1)} KiB enfileirados
      </p>}
      {['closed', 'error'].includes(status.state) && <p>Para reconectar, confirme que o pedido ainda está aprovado e não expirou. O agente precisa verificar novamente sua identidade se a credencial venceu; fingerprint e autorização do monitor serão solicitados de novo.</p>}
    </div>}
    <details className="rounded-xl border border-domus-border p-4">
    <summary className="cursor-pointer rounded font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">Diagnóstico avançado de sinalização</summary>
    <p className="my-3 text-sm text-domus-muted">Ferramentas técnicas para investigar o canal. Não é necessário enviar sinais manualmente para compartilhar a tela.</p>
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault(); setError('')
      if (!native || statusUnavailable || status?.state !== 'ready' || !status.cipherReady) return
      void sendRelaySignal(kind, payload).then(() => setPayload('')).catch((e: unknown) => setError(typeof e === 'string' ? e : 'Sinal não enviado.'))
    }}>
      <Label>Tipo de sinal<Select aria-label="Tipo de sinal" value={kind} onChange={(e) => setKind(e.target.value)}><option value="ice">ice</option><option value={role === 'agent' ? 'answer' : 'offer'}>{role === 'agent' ? 'answer' : 'offer'}</option></Select></Label>
      <Label>Texto diagnóstico de sinalização, até 8 KiB<Input aria-label="Texto diagnóstico de sinalização" value={payload} maxLength={8192} onChange={(e) => setPayload(e.target.value)} /></Label>
      <Button disabled={!native || statusUnavailable || status?.state !== 'ready' || !status.cipherReady || !payload || new TextEncoder().encode(payload).length > 8192}>Enviar sinal diagnóstico</Button>
    </form>
    </details>
    {status && !statusUnavailable && status.state === 'ready' && <NativeSessionPanel status={status} onUpdate={setStatus} />}
    {notice && <p role="status">{notice}</p>}
    {error && <Alert role="alert" variant="danger">{error}</Alert>}
    <p className="text-sm text-domus-muted">Compartilhamento exige autorização local adicional por monitor. O fechamento local encerra IO e o canal; a revogação persistente do pedido fica na aba de consentimento. O servidor monitora revogações com latência, sem garantia instantânea.</p>
    </CardContent>
  </Card>
}
