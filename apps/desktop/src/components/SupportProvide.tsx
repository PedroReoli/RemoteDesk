import { useEffect, useRef, useState, type FormEvent } from 'react'
import { hasNativeAgent } from '../services/agentPairing'
import { operatorLogin, operatorCall, statusLabels, scopeLabel, errorMessage, type OperatorSession, type SupportResult, type SupportRequest } from '../services/support'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Input } from './ui/input'
import { Label } from './ui/label'

export function SupportProvide({ apiUrl, session, onSession, result, onResult, onConnect }: {
  apiUrl: string; session: OperatorSession | null; onSession: (value: OperatorSession) => void;
  result: SupportResult | null; onResult: (value: SupportResult) => void; onConnect: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fresh, setFresh] = useState(false)
  const [clock, setClock] = useState(Date.now)
  const [email, setEmail] = useState('')
  const password = useRef<HTMLInputElement>(null)
  const code = useRef<HTMLInputElement>(null)
  const callback = useRef(onResult); callback.current = onResult
  const currentResult = useRef(result); currentResult.current = result
  const identity = useRef({ apiUrl, token: session?.accessToken }); identity.current = { apiUrl, token: session?.accessToken }
  const native = hasNativeAgent()
  const requestId = result?.request.id
  const accessToken = session?.accessToken
  useEffect(() => { const t = window.setInterval(() => setClock(Date.now()), 1000); return () => window.clearInterval(t) }, [])
  useEffect(() => {
    if (!accessToken || !requestId) { setFresh(false); return }
    let live = true; let pending = false
    const id = requestId; const token = accessToken
    const poll = async () => {
      if (pending) return
      const current = currentResult.current
      if (!current || current.request.id !== id || !['PENDING', 'APPROVED'].includes(current.request.status)) return
      if (Date.parse(current.request.expiresAt) <= Date.now()) {
        if (live) { callback.current({ ...current, request: { ...current.request, status: 'EXPIRED' } }); setFresh(false) }; return
      }
      pending = true
      try {
        const request = await operatorCall<SupportRequest>(apiUrl, token, 'status', { id })
        if (live && currentResult.current?.request.id === id) { callback.current({ ...currentResult.current, request }); setFresh(true); setError('') }
      } catch (error) { if (live) { setFresh(false); setError(errorMessage(error)) } }
      finally { pending = false }
    }
    setFresh(false); void poll(); const t = window.setInterval(() => void poll(), 3000)
    return () => { live = false; window.clearInterval(t) }
  }, [apiUrl, accessToken, requestId])
  const autoConnectRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (result && result.request.status === 'APPROVED' && Date.parse(result.request.expiresAt) > clock) {
      if (!autoConnectRef.current.has(result.request.id)) {
        autoConnectRef.current.add(result.request.id)
        onConnect(result.request.id)
      }
    }
  }, [result, clock, onConnect])
  async function login(event: FormEvent) {
    event.preventDefault(); if (busy) return
    const secret = password.current?.value || ''; if (password.current) password.current.value = ''
    setBusy(true); setError('')
    const origin = apiUrl
    try {
      const authenticated = await operatorLogin(origin, email.trim(), secret)
      if (identity.current.apiUrl === origin) onSession(authenticated)
    } catch (error) { setError(errorMessage(error)) }
    finally { setBusy(false) }
  }
  async function request(event: FormEvent) {
    event.preventDefault(); if (busy || !session) return
    const value = code.current?.value.trim() || ''; if (code.current) code.current.value = ''
    setBusy(true); setError(''); const token = session.accessToken
    try {
      const requested = await operatorCall<SupportResult>(apiUrl, token, 'redeem', { code: value })
      if (identity.current.apiUrl === apiUrl && identity.current.token === token) onResult(requested)
    } catch (error) { setError(errorMessage(error)) }
    finally { setBusy(false) }
  }
  const status = result && Date.parse(result.request.expiresAt) <= clock && ['PENDING', 'APPROVED'].includes(result.request.status) ? 'EXPIRED' : result?.request.status
  const active = status === 'PENDING' || status === 'APPROVED'
  return <div className="space-y-5">
    {!native && <Alert variant="warning">Use o aplicativo Windows para prestar suporte. O navegador não conecta nem prepara uma identidade.</Alert>}
    {!session ? <Card><CardHeader><CardTitle>Entrar como prestador</CardTitle><CardDescription>Somente quem presta suporte precisa de uma conta. No primeiro acesso, este Windows prepara uma identidade protegida para sua conta.</CardDescription></CardHeader><CardContent><form onSubmit={login} className="grid gap-4 md:grid-cols-2"><Label htmlFor="provider-email">E-mail<Input id="provider-email" type="email" autoComplete="username" required value={email} disabled={busy} onChange={e => setEmail(e.target.value)} /></Label><Label htmlFor="provider-password">Senha<Input ref={password} id="provider-password" type="password" autoComplete="current-password" required maxLength={256} disabled={busy} /></Label><Button disabled={!native || busy}>{busy ? 'Conferindo acesso…' : 'Entrar e preparar este Windows'}</Button><p className="text-sm text-domus-muted md:col-span-2">A senha e o acesso não são salvos pelo aplicativo. Uma chave existente em outro Windows não será substituída automaticamente.</p></form></CardContent></Card> : <>
      <Card><CardHeader><CardTitle>Conectar por código</CardTitle><CardDescription>Peça à pessoa atendida um código de uso único. Ela precisará aprovar o pedido e escolher o monitor.</CardDescription></CardHeader><CardContent className="space-y-4"><form onSubmit={request} className="flex flex-col gap-3 sm:flex-row sm:items-end"><Label htmlFor="received-support-code" className="flex-1">Código recebido<Input ref={code} id="received-support-code" required minLength={86} maxLength={86} autoComplete="off" spellCheck={false} disabled={busy || active} placeholder="Cole aqui o código completo" /></Label><Button disabled={!native || busy || active}>{busy ? 'Solicitando…' : 'Solicitar atendimento'}</Button></form><p className="text-sm text-domus-muted">Sua identificação para a pessoa atendida: <strong>{session.name}</strong>.</p><details><summary className="cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">Conferir identidade com a outra pessoa</summary><p className="my-2 text-sm">Confira este fingerprint por um canal independente, como uma ligação. A janela Windows da outra ponta mostrará o mesmo valor.</p><code className="block break-all text-xs">{session.fingerprint}</code></details></CardContent></Card>
      {result && status && <Card><CardHeader><CardTitle>Atendimento de {result.hostname}</CardTitle><CardDescription>{scopeLabel(result.request.scope)}</CardDescription></CardHeader><CardContent className="space-y-4"><Badge variant={status === 'APPROVED' ? 'success' : status === 'PENDING' ? 'warning' : 'neutral'}>{statusLabels[status]}</Badge>{active && <p className="text-sm">Válido por mais {Math.max(0, Math.ceil((Date.parse(result.request.expiresAt) - clock) / 1000))} segundos. A decisão é atualizada automaticamente.</p>}{status === 'PENDING' && <p>Aguarde a pessoa atendida conferir e aprovar o pedido no Windows.</p>}{!active && <p>O pedido foi encerrado. Para tentar novamente, peça um novo código ou use uma autorização recorrente válida.</p>}<div className="flex flex-wrap gap-3">{status === 'APPROVED' && <Button disabled={busy || !fresh} onClick={() => onConnect(result.request.id)}>Conectar atendimento aprovado</Button>}{active && <Button variant="danger" disabled={busy} onClick={() => {
        setBusy(true); setError('')
        void operatorCall<SupportRequest>(apiUrl, session.accessToken, 'revoke', { id: result.request.id }).then(request => { if (identity.current.apiUrl === apiUrl && identity.current.token === session.accessToken) onResult({ ...result, request }) }).catch(error => setError(errorMessage(error))).finally(() => setBusy(false))
      }}>Cancelar pedido</Button>}</div><details><summary className="cursor-pointer rounded text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">Identificador para suporte técnico</summary><code className="break-all text-xs">{result.request.id}</code></details></CardContent></Card>}
    </>}
    {error && <Alert role="alert" variant="danger">{error}</Alert>}
  </div>
}
