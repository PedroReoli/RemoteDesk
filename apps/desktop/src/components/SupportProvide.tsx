import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Clipboard, ShieldCheck } from 'lucide-react'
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
  const [inputCode, setInputCode] = useState('')
  const password = useRef<HTMLInputElement>(null)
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
  const cleanCode = inputCode.trim()
  const isValidFormat = cleanCode.startsWith('RD1.') && cleanCode.length === 86
  async function pasteCode() {
    try {
      const text = await navigator.clipboard.readText()
      if (text) setInputCode(text.trim())
    } catch {
      setError('Não foi possível ler a área de transferência. Cole o código manualmente com Ctrl+V.')
    }
  }
  async function request(event: FormEvent) {
    event.preventDefault(); if (busy || !session) return
    const value = cleanCode; setInputCode('')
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
      <Card><CardHeader><CardTitle>Conectar por código</CardTitle><CardDescription>Peça à pessoa atendida o código de acesso temporário. Ela precisará aprovar o pedido e escolher o monitor na tela dela.</CardDescription></CardHeader><CardContent className="space-y-4">
        <form onSubmit={request} className="space-y-3">
          <Label htmlFor="received-support-code">Código recebido</Label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input id="received-support-code" required minLength={86} maxLength={86} autoComplete="off" spellCheck={false} disabled={busy || active} value={inputCode} onChange={e => setInputCode(e.target.value)} placeholder="Ex: RD1.MCowBQYDK2VwAyEA... (86 caracteres)" className="font-mono text-xs tracking-wider" />
            <div className="flex gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={pasteCode} disabled={busy || active} className="gap-1.5 shrink-0">
                <Clipboard className="size-3.5" />
                Colar
              </Button>
              <Button disabled={!native || busy || active || !cleanCode} className="gap-2 shrink-0">
                {busy ? 'Solicitando…' : 'Solicitar atendimento'}
              </Button>
            </div>
          </div>
          <div className="flex items-center justify-between text-xs">
            {inputCode.length > 0 ? (
              isValidFormat ? (
                <span className="flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                  <Check className="size-3.5" /> Formato criptográfico válido (RD1 · 86 caracteres)
                </span>
              ) : (
                <span className="text-amber-600 dark:text-amber-400">
                  Código digitado: {cleanCode.length} caracteres (formato padrão: RD1... de 86 caracteres)
                </span>
              )
            ) : (
              <span className="text-domus-muted">Dica: clique em Colar para preencher direto da sua área de transferência.</span>
            )}
          </div>
        </form>
        <p className="text-xs text-domus-muted">Sua identificação transmitida para a pessoa atendida: <strong className="text-domus-ink">{session.name}</strong>.</p>
        <details className="text-xs text-domus-muted"><summary className="cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent font-medium">Conferir identidade criptográfica (Fingerprint)</summary><p className="my-2">A janela oficial do Windows na outra ponta exibirá este mesmo valor antes da autorização:</p><code className="block break-all bg-domus-paper/80 p-2 rounded text-[11px] font-mono text-domus-ink">{session.fingerprint}</code></details>
      </CardContent></Card>
      {result && status && <Card className="border-domus-accent/40"><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle>Atendimento de {result.hostname}</CardTitle><Badge variant={status === 'APPROVED' ? 'success' : status === 'PENDING' ? 'warning' : 'neutral'}>{statusLabels[status]}</Badge></div><CardDescription>{scopeLabel(result.request.scope)}</CardDescription></CardHeader><CardContent className="space-y-4">
        {status === 'PENDING' && (
          <div className="flex items-center gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            <span className="relative flex size-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-500 opacity-75" />
              <span className="relative inline-flex size-2.5 rounded-full bg-amber-500" />
            </span>
            <span><strong>Aguardando aprovação do cliente.</strong> A janela oficial do Windows está aberta no computador remoto para confirmação da identidade e escolha do monitor.</span>
          </div>
        )}
        {status === 'APPROVED' && (
          <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-200">
            <ShieldCheck className="size-4 text-emerald-600 shrink-0" />
            <span><strong>Aprovado pelo cliente!</strong> Monitor autorizado e chaves de segurança confirmadas. Clique em Conectar abaixo para iniciar a transmissão.</span>
          </div>
        )}
        {active && <p className="text-xs text-domus-muted">Tempo restante para aprovação: <strong>{Math.max(0, Math.ceil((Date.parse(result.request.expiresAt) - clock) / 1000))}s</strong></p>}
        {!active && <p className="text-xs text-domus-muted">O pedido foi encerrado. Para tentar novamente, peça um novo código ou utilize uma autorização recorrente.</p>}
        <div className="flex flex-wrap gap-2.5">{status === 'APPROVED' && <Button disabled={busy || !fresh} onClick={() => onConnect(result.request.id)} className="bg-domus-accent font-semibold text-domus-ink hover:bg-domus-accent/90">Conectar atendimento aprovado</Button>}{active && <Button variant="danger" size="sm" disabled={busy} onClick={() => {
        setBusy(true); setError('')
        void operatorCall<SupportRequest>(apiUrl, session.accessToken, 'revoke', { id: result.request.id }).then(request => { if (identity.current.apiUrl === apiUrl && identity.current.token === session.accessToken) onResult({ ...result, request }) }).catch(error => setError(errorMessage(error))).finally(() => setBusy(false))
      }}>Cancelar pedido</Button>}</div><details className="text-xs text-domus-muted"><summary className="cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">Identificador do chamado</summary><code className="break-all text-[11px]">{result.request.id}</code></details></CardContent></Card>}
    </>}
    {error && <Alert role="alert" variant="danger">{error}</Alert>}
  </div>
}
