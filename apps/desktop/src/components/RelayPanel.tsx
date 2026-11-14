import { useEffect, useRef, useState, type FormEvent } from 'react'
import { hasNativeAgent } from '../services/agentPairing'
import { getApiUrl } from '../services/apiClient'
import { NativeSessionPanel } from './NativeSessionPanel'
import { connectAgentRelay, connectOperatorRelay, connectAgentMutualRelay, connectOperatorMutualRelay, relayStatus, closeRelay, sendRelaySignal, type RelayStatus } from '../services/relay'

export function RelayPanel() {
  const [role, setRole] = useState<'agent' | 'operator'>('agent')
  const [requestId, setRequestId] = useState('')
  const [apiUrl, setApiUrl] = useState(getApiUrl)
  const [port, setPort] = useState(3002)
  const [status, setStatus] = useState<RelayStatus | null>(null)
  const [statusUnavailable, setStatusUnavailable] = useState(false)
  const [kind, setKind] = useState('ice')
  const [payload, setPayload] = useState('')
  const token = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mutual = true
  const [peerPublicKey, setPeerPublicKey] = useState('')
  const native = hasNativeAgent()
  const active = status && !['closed', 'error'].includes(status.state)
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
    const secret = token.current?.value || ''
    if (token.current) token.current.value = ''
    setBusy(true); setError('')
    try { setStatus(mutual
      ? role === 'agent' ? await connectAgentMutualRelay(requestId.trim(), port, peerPublicKey.trim()) : await connectOperatorMutualRelay(apiUrl.trim(), requestId.trim(), secret.trim(), port, peerPublicKey.trim())
      : role === 'agent' ? await connectAgentRelay(requestId.trim(), port) : await connectOperatorRelay(apiUrl.trim(), requestId.trim(), secret.trim(), port)) }
    catch (e) { setError(typeof e === 'string' ? e : e instanceof Error ? e.message : 'Sinalização não conectada.') }
    finally { setBusy(false) }
  }
  return <section aria-labelledby="relay-title" className="space-y-4">
    <h2 id="relay-title" className="text-xl font-bold">Relay TLS e sessão experimental</h2>
    <p>O certificado e o hostname são validados pelo Windows; não existe opção de ignorar TLS. O modo mútuo exige fingerprint conferido e confirmação cifrada antes de oferecer compartilhamento do monitor no diálogo nativo.</p>
    <p>Agente: exige pedido aprovado no diálogo nativo desta execução e identidade válida. Operador: exige JWT e pedido próprio aprovado. O relay usa o hostname da API e a porta informada, sem escolher outro servidor.</p>
    {!native && <p role="status">Abra o aplicativo Windows para conectar o relay nativo.</p>}
    <form onSubmit={connect} className="grid gap-3 md:grid-cols-2">
      <label>Papel local<select aria-label="Papel local" value={role} disabled={!!active || busy} onChange={(e) => { setRole(e.target.value as typeof role); setKind('ice') }}><option value="agent">Agente / host</option><option value="operator">Operador</option></select></label>
      <label>ID do pedido aprovado<input aria-label="ID do pedido aprovado" required maxLength={128} value={requestId} disabled={!!active || busy} onChange={(e) => setRequestId(e.target.value)} /></label>
      <label>Porta TCP/TLS<input aria-label="Porta TCP/TLS" type="number" min={1} max={65535} required value={port} disabled={!!active || busy} onChange={(e) => setPort(Number(e.target.value))} /></label>
      {role === 'operator' && <><label>Origem da API<input type="url" required value={apiUrl} disabled={!!active || busy} onChange={(e) => setApiUrl(e.target.value)} /></label><label>JWT do operador<input ref={token} type="password" autoComplete="off" required disabled={!!active || busy} /></label></>}
      <p className="md:col-span-2">Handshake mútuo obrigatório: a identidade remota deve ser conferida por canal independente.</p>
      {mutual && <><label className="md:col-span-2">Chave Ed25519 pública remota SPKI DER base64url<input aria-label="Chave pública remota" value={peerPublicKey} required maxLength={59} minLength={59} disabled={!!active || busy} onChange={e => setPeerPublicKey(e.target.value)} /></label><p className="md:col-span-2">Obtenha esta chave da outra ponta por canal autenticado independente. Confira seu fingerprint na janela Windows. Ambas as pontas precisam de identidade cadastrada. A confirmação do relay sozinha não autoriza compartilhamento: o host ainda precisa autorizar o monitor no diálogo Windows.</p></>}
      <button disabled={!native || !!active || busy || statusUnavailable}>Conectar sinalização</button>
    </form>
    <button disabled={!native || (!active && !statusUnavailable)} onClick={() => { void closeRelay().then((value) => { setStatus(value); setStatusUnavailable(false) }).catch(() => setError('Falha ao solicitar fechamento nativo.')) }}>Fechar canal local</button>
    {statusUnavailable && <p role="alert">Estado nativo de sinalização indisponível. Envio e reconexão bloqueados até nova confirmação. Você pode solicitar o fechamento local.</p>}
    {status && <div role="status" className="rounded-xl border border-domus-border p-4">
      {statusUnavailable && <p>Último estado conhecido, sem confirmação atual:</p>}
      <p>{status.message}</p><p>Estado: {status.state} · Papel: {status.role}</p>
      <p>Pedido: {status.requestId} · Agente: {status.deviceId} · Operador: {status.operatorId} · Ação: {status.scope}</p>
      <p>Destino: {status.host}:{status.port} · Sinais recebidos: {status.received} · Último tipo: {status.lastKind || 'nenhum'}</p>
    </div>}
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault(); setError('')
      if (!native || statusUnavailable || status?.state !== 'ready' || !status.cipherReady) return
      void sendRelaySignal(kind, payload).then(() => setPayload('')).catch((e: unknown) => setError(typeof e === 'string' ? e : 'Sinal não enviado.'))
    }}>
      <label>Tipo de sinal<select aria-label="Tipo de sinal" value={kind} onChange={(e) => setKind(e.target.value)}><option value="ice">ice</option><option value={role === 'agent' ? 'answer' : 'offer'}>{role === 'agent' ? 'answer' : 'offer'}</option></select></label>
      <label>Texto diagnóstico de sinalização, até 8 KiB<input aria-label="Texto diagnóstico de sinalização" value={payload} maxLength={8192} onChange={(e) => setPayload(e.target.value)} /></label>
      <button disabled={!native || statusUnavailable || status?.state !== 'ready' || !status.cipherReady || !payload || new TextEncoder().encode(payload).length > 8192}>Enviar sinal diagnóstico</button>
    </form>
    {status && !statusUnavailable && status.state === 'ready' && <NativeSessionPanel status={status} onUpdate={setStatus} />}
    {error && <p role="alert">{error}</p>}
    <p className="text-sm text-domus-muted">Compartilhamento exige autorização local adicional por monitor. O fechamento local encerra IO e o canal; a revogação persistente do pedido fica na aba de consentimento. O servidor monitora revogações com latência, sem garantia instantânea.</p>
  </section>
}
