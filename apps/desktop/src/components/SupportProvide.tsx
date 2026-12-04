import { ConfirmAction } from './ui/confirm-action'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Clipboard, ShieldCheck } from 'lucide-react'
import { hasNativeAgent } from '../services/agentPairing'
import { operatorLogin, operatorCall, statusLabels, scopeLabel, errorMessage, type OperatorSession, type SupportResult, type SupportRequest } from '../services/support'
import { readSupportInvite } from '../services/supportInvite'
import type { UiDiagnostic } from '../types/uiEvents'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Input } from './ui/input'
import { Label } from './ui/label'

export function SupportProvide({ apiUrl, session, onSession, result, onResult, onConnect, connectionBusy, pendingInvite, onInviteStaged, onDiagnostic }: {
  apiUrl: string; session: OperatorSession | null; onSession: (value: OperatorSession) => void;
  result: SupportResult | null; onResult: (value: SupportResult) => void; onConnect: (id: string) => void;
  connectionBusy: boolean;
  pendingInvite?: string | null;
  onInviteStaged?: () => void;
  onDiagnostic?: UiDiagnostic;
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fresh, setFresh] = useState(false)
  const [clock, setClock] = useState(Date.now)
  const [email, setEmail] = useState('')
  const [inputCode, setInputCode] = useState('')
  const password = useRef<HTMLInputElement>(null)
  const callback = useRef(onResult); callback.current = onResult
  const currentResult = useRef(result); currentResult.current = result
  const identity = useRef({ apiUrl, token: session?.accessToken }); identity.current = { apiUrl, token: session?.accessToken }
  const native = hasNativeAgent()
  const requestId = result?.request.id
  const accessToken = session?.accessToken
  useEffect(() => {
    if (pendingInvite) {
      setInputCode(pendingInvite)
      onInviteStaged?.()
    }
  }, [pendingInvite, onInviteStaged])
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
  async function login(event: FormEvent) {
    event.preventDefault(); if (busy) return
    const secret = password.current?.value || ''; if (password.current) password.current.value = ''
    setBusy(true); setError('')
    onDiagnostic?.('operator_login', 'started')
    const origin = apiUrl
    try {
      const authenticated = await operatorLogin(origin, email.trim(), secret)
      if (identity.current.apiUrl === origin) { onSession(authenticated); onDiagnostic?.('operator_login', 'succeeded') }
    } catch (error) { setError(errorMessage(error)); onDiagnostic?.('operator_login', 'failed') }
    finally { setBusy(false) }
  }
  const inviteCode = readSupportInvite(inputCode, apiUrl)
  async function pasteCode() {
    try {
      const text = await navigator.clipboard.readText()
      if (text.length <= 2048) setInputCode(text.trim())
    } catch {
      setError('Não foi possível ler a área de transferência. Cole o código manualmente com Ctrl+V.')
    }
  }
  async function request(event: FormEvent) {
    event.preventDefault(); if (busy || !session || !inviteCode) return
    setInputCode('')
    setBusy(true); setError(''); const token = session.accessToken
    onDiagnostic?.('request_send', 'started')
    try {
      const requested = await operatorCall<SupportResult>(apiUrl, token, 'redeem', { code: inviteCode })
      if (identity.current.apiUrl === apiUrl && identity.current.token === token) { onResult(requested); onDiagnostic?.('request_send', 'succeeded') }
    } catch (error) { setError(errorMessage(error)); onDiagnostic?.('request_send', 'failed') }
    finally { setBusy(false) }
  }
  const status = result && Date.parse(result.request.expiresAt) <= clock && ['PENDING', 'APPROVED'].includes(result.request.status) ? 'EXPIRED' : result?.request.status
  const active = status === 'PENDING' || status === 'APPROVED'
  return <div className="space-y-5">
    {!native && <Alert variant="warning">Use o aplicativo Windows para prestar suporte. O navegador não conecta nem prepara uma identidade.</Alert>}
    {!session ? <Card as="section" aria-labelledby="provider-login-title" className="domus-provider-login shadow-none">
      <CardHeader className="domus-provider-intro">
        <ShieldCheck className="mb-3 size-8 text-domus-accent" aria-hidden="true" />
        <CardTitle id="provider-login-title" className="text-2xl">Entre para prestar suporte</CardTitle>
        <CardDescription className="text-sm leading-6">Depois de entrar, use o código ou o link que a pessoa atendida enviou.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={login} className="grid gap-4">
          <Label htmlFor="provider-email">E-mail<Input id="provider-email" type="email" className="mt-2 min-h-11" autoComplete="username" required value={email} disabled={busy} onChange={e => setEmail(e.target.value)} /></Label>
          <Label htmlFor="provider-password">Senha<Input ref={password} id="provider-password" type="password" className="mt-2 min-h-11" autoComplete="current-password" required maxLength={256} disabled={busy} /></Label>
          <Button disabled={!native || busy}>{busy ? 'Conferindo acesso…' : 'Entrar e preparar este Windows'}</Button>
          <p className="text-xs text-domus-muted">No primeiro acesso, o aplicativo prepara a identidade deste Windows para sua conta.</p>
        </form>
      </CardContent>
    </Card> : <>
      <Card className="domus-connection-panel"><CardHeader className="domus-connection-intro"><CardTitle>Abra o convite recebido</CardTitle><CardDescription>A pessoa atendida aprova o pedido e escolhe o monitor no Windows.</CardDescription></CardHeader><CardContent className="space-y-4">
        <form onSubmit={request} className="space-y-3">
          <Label htmlFor="received-support-code">Link ou código do convite</Label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input id="received-support-code" required maxLength={2048} autoComplete="off" spellCheck={false} disabled={busy || active} value={inputCode} onChange={e => setInputCode(e.target.value)} aria-describedby={inputCode && !inviteCode ? 'invite-format-help' : undefined} aria-invalid={!!inputCode && !inviteCode} className="min-h-11 min-w-0" />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={pasteCode} disabled={busy || active} className="gap-1.5 shrink-0">
                <Clipboard className="size-3.5" />
                Colar
              </Button>
              <Button disabled={!native || busy || active || !inviteCode} className="gap-2 shrink-0">
                {busy ? 'Solicitando…' : 'Solicitar atendimento'}
              </Button>
            </div>
          </div>
          {inputCode && !inviteCode && <p id="invite-format-help" className="text-xs text-domus-muted">
            Cole o código inteiro ou um link de convite do servidor configurado.
          </p>}
        </form>
        <p className="text-xs text-domus-muted">Sua identificação transmitida para a pessoa atendida: <strong className="text-domus-ink">{session.name}</strong>.</p>
        <details className="text-xs text-domus-muted"><summary className="cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent font-medium">Conferir identidade criptográfica (Fingerprint)</summary><p className="my-2">A janela oficial do Windows na outra ponta exibirá este mesmo valor antes da autorização:</p><code className="block break-all bg-domus-paper/80 p-2 rounded text-[11px] font-mono text-domus-ink">{session.fingerprint}</code></details>
      </CardContent></Card>
      {result && status && <Card className="border-domus-accent/40"><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle>Atendimento de {result.hostname}</CardTitle><Badge variant={status === 'APPROVED' ? 'success' : status === 'PENDING' ? 'warning' : 'neutral'}>{statusLabels[status]}</Badge></div><CardDescription>{scopeLabel(result.request.scope)}</CardDescription></CardHeader><CardContent className="space-y-4">
        {status === 'PENDING' && (
          <div role="status" className="domus-motion-enter flex items-center gap-3 rounded-lg border border-domus-warning/40 bg-domus-warning-soft p-3 text-domus-ink">
            <span className="relative flex size-2.5">
              <span className="relative inline-flex size-2.5 rounded-full bg-domus-warning" />
            </span>
            <span><strong>Aguardando aprovação da pessoa atendida.</strong> Ela precisa revisar o pedido no Windows.</span>
          </div>
        )}
        {status === 'APPROVED' && (
          <div role="status" className="domus-motion-enter flex items-center gap-3 rounded-lg border border-domus-success/40 bg-domus-success-soft p-3 text-domus-ink">
            <ShieldCheck className="size-4 shrink-0 text-domus-success" aria-hidden="true" />
            <span><strong>Pedido aprovado.</strong> Ao conectar, o aplicativo confere o canal. A pessoa atendida ainda precisa autorizar o monitor no Windows.</span>
          </div>
        )}
        {active && <p className="text-xs text-domus-muted">{status === 'PENDING' ? 'Tempo para responder ao pedido' : 'Validade do pedido'}: <strong>{Math.max(0, Math.ceil((Date.parse(result.request.expiresAt) - clock) / 1000))}s</strong></p>}
        {!active && <p className="text-xs text-domus-muted">O pedido foi encerrado. Para tentar novamente, peça um novo código ou utilize uma autorização recorrente.</p>}
        <div className="flex flex-wrap gap-2.5">{status === 'APPROVED' && <Button disabled={!native || busy || connectionBusy || !fresh} onClick={() => onConnect(result.request.id)}>Conectar atendimento aprovado</Button>}{active && <ConfirmAction variant="danger" size="sm" disabled={busy} heading="Cancelar pedido de suporte?" consequence="O pedido atual será revogado. Uma nova tentativa exige outro pedido e nova aprovação da pessoa atendida." onConfirm={() => {
        setBusy(true); setError('')
        void operatorCall<SupportRequest>(apiUrl, session.accessToken, 'revoke', { id: result.request.id }).then(request => { if (identity.current.apiUrl === apiUrl && identity.current.token === session.accessToken) onResult({ ...result, request }) }).catch(error => setError(errorMessage(error))).finally(() => setBusy(false))
      }}>Cancelar pedido</ConfirmAction>}</div><details className="text-xs text-domus-muted"><summary className="cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">Identificador do chamado</summary><code className="break-all text-[11px]">{result.request.id}</code></details></CardContent></Card>}
    </>}
    {error && <Alert role="alert" variant="danger">{error}</Alert>}
  </div>
}
