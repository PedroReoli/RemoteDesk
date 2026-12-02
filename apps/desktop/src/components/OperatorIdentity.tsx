import { ConfirmAction } from './ui/confirm-action'
import { useRef, useState, type FormEvent } from 'react'
import { hasNativeAgent } from '../services/agentPairing'
import { getApiUrl } from '../services/apiClient'
import { operatorIdentityStatus, registerOperatorIdentity, revokeOperatorIdentity, type OperatorIdentityStatus } from '../services/operatorIdentity'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'

const identityPresentation: Record<OperatorIdentityStatus['status'], { label: string; variant: 'neutral' | 'success' | 'warning' | 'danger' }> = {
  NOT_REGISTERED: { label: 'Não cadastrada', variant: 'neutral' },
  REGISTER_PENDING: { label: 'Cadastro pendente', variant: 'warning' },
  REGISTERED: { label: 'Ativa', variant: 'success' },
  REVOKE_PENDING: { label: 'Revogação pendente', variant: 'warning' },
  REVOKED: { label: 'Revogada', variant: 'danger' },
}

export function OperatorIdentity() {
  const [apiUrl, setApiUrl] = useState(getApiUrl)
  const [email, setEmail] = useState('')
  const [userId, setUserId] = useState('')
  const [version, setVersion] = useState(0)
  const [identity, setIdentity] = useState<OperatorIdentityStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const password = useRef<HTMLInputElement>(null)
  function reset() { setIdentity(null); setConfirmed(false); setError('') }
  async function run(revoke: boolean) {
    if (busy || !confirmed) return
    const secret = password.current?.value || ''
    if (password.current) password.current.value = ''
    setBusy(true); setError(''); setIdentity(null); setConfirmed(false)
    try {
      const result = revoke
        ? await revokeOperatorIdentity(apiUrl.trim(), userId.trim(), email.trim(), secret)
        : await registerOperatorIdentity(apiUrl.trim(), email.trim(), secret, version)
      setIdentity(result); setUserId(result.userId)
      if (result.status === 'REGISTERED') setVersion(result.version)
    } catch (e) {
      setError(typeof e === 'string' ? e : e instanceof Error ? e.message : 'Operação não confirmada.')
      if (userId.trim()) {
        try { setIdentity(await operatorIdentityStatus(apiUrl.trim(), userId.trim())) } catch { /* Never claim current status when native storage is unavailable. */ }
      }
    } finally { setBusy(false) }
  }
  function submit(e: FormEvent) { e.preventDefault(); void run(false) }
  return <Card as="section" aria-labelledby="operator-title">
    <CardHeader><CardTitle id="operator-title">Identidade do operador</CardTitle><CardDescription>Cadastre a chave Ed25519 desta conta neste Windows. A chave privada permanece no processo nativo e cada conexão ainda exige handshake, permissão e consentimento.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
    {!hasNativeAgent() && <Alert role="status" variant="warning">Use o aplicativo Windows instalado para gerenciar a identidade.</Alert>}
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
      <Label htmlFor="operator-url">Origem HTTPS da API<Input id="operator-url" type="url" required value={apiUrl} disabled={busy} onChange={e => { setApiUrl(e.target.value); reset() }} /></Label>
      <Label htmlFor="operator-email">E-mail da conta<Input id="operator-email" type="email" required autoComplete="username" value={email} disabled={busy} onChange={e => { setEmail(e.target.value); reset() }} /></Label>
      <Label htmlFor="operator-password">Senha da conta<Input ref={password} id="operator-password" type="password" required autoComplete="off" maxLength={256} disabled={busy} /></Label>
      <Label htmlFor="operator-version">Versão esperada no servidor<Input id="operator-version" type="number" min={0} max={2147483646} required value={version} disabled={busy} onChange={e => { setVersion(Number(e.target.value)); reset() }} /></Label>
      <p className="text-sm md:col-span-2">Primeiro cadastro: versão 0. Para rotação, use a versão confirmada pelo servidor. Se uma resposta se perder, a chave ficará pendente; não adivinhe a versão. Consulte o administrador.</p>
      <Label htmlFor="operator-account">ID da conta para consulta ou revogação<Input id="operator-account" maxLength={128} value={userId} disabled={busy} onChange={e => { setUserId(e.target.value); reset() }} /></Label>
      <Label className="flex items-center gap-2"><Checkbox checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />Confirmo a origem, conta e alteração da identidade.</Label>
      <Button disabled={!hasNativeAgent() || busy || !confirmed}>Cadastrar ou rotacionar chave</Button>
      <ConfirmAction variant="danger" disabled={!hasNativeAgent() || busy || !confirmed || !userId.trim() || !email.trim()} heading="Revogar identidade do prestador?" consequence="O acesso desta identidade será bloqueado localmente e a API receberá a solicitação de revogação. Um novo registro será necessário para voltar a prestar suporte." onConfirm={() => void run(true)}>Bloquear localmente e revogar na API</ConfirmAction>
      <Button type="button" variant="secondary" disabled={!hasNativeAgent() || busy || !userId.trim()} onClick={() => {
        setBusy(true); setError(''); setIdentity(null)
        void operatorIdentityStatus(apiUrl.trim(), userId.trim()).then(setIdentity)
          .catch((e: unknown) => setError(typeof e === 'string' ? e : 'Estado local indisponível.'))
          .finally(() => setBusy(false))
      }}>Consultar estado local</Button>
    </form>
    <p>Revogar bloqueia esta identidade local antes de acessar a rede. Falhas mantêm a revogação pendente após reinício. O fechamento de outros computadores ainda depende do contrato do servidor.</p>
    {busy && <p role="status">Processando identidade no Windows…</p>}
    {error && <Alert role="alert" variant="danger">{error}</Alert>}
    {identity && <div role="status" className="space-y-3 rounded-xl border border-domus-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-domus-ink">Identidade neste Windows</p>
        <Badge variant={identityPresentation[identity.status].variant}>{identityPresentation[identity.status].label}</Badge>
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        <div><dt className="text-domus-muted">Origem da API</dt><dd className="break-all font-medium text-domus-ink">{identity.origin}</dd></div>
        <div><dt className="text-domus-muted">Conta</dt><dd className="break-all font-medium text-domus-ink">{identity.userId}</dd></div>
        <div><dt className="text-domus-muted">Última versão confirmada</dt><dd className="font-medium text-domus-ink">{identity.version}</dd></div>
      </dl>
      <p className="text-sm text-domus-muted">Fingerprint da identidade local</p><code className="block break-all">{identity.fingerprint}</code>
      <p>Chave pública Ed25519 para conferir na outra ponta:</p><code className="block break-all">{identity.publicKey}</code>
      {identity.status.endsWith('PENDING') && <p>Operação não reconciliada; chave bloqueada para uso. Nenhuma sessão foi iniciada.</p>}
    </div>}
    </CardContent>
  </Card>
}
