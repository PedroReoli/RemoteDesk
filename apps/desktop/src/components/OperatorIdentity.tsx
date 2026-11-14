import { useRef, useState, type FormEvent } from 'react'
import { hasNativeAgent } from '../services/agentPairing'
import { getApiUrl } from '../services/apiClient'
import { operatorIdentityStatus, registerOperatorIdentity, revokeOperatorIdentity, type OperatorIdentityStatus } from '../services/operatorIdentity'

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
  return <section aria-labelledby="operator-title" className="space-y-4 rounded-xl border border-domus-border bg-domus-surface p-4">
    <h2 id="operator-title" className="text-xl font-bold">Identidade do operador</h2>
    <p>Cadastre ou substitua a chave Ed25519 desta conta neste Windows. HTTPS é obrigatório. O login e a confirmação de senha ocorrem no processo nativo; a chave privada não é enviada ao frontend.</p>
    <p>O cadastro da chave não inicia compartilhamento. O estado abaixo registra a última confirmação; cada conexão ainda exige handshake, permissão e consentimento local do monitor.</p>
    {!hasNativeAgent() && <p role="status">Use o aplicativo Windows instalado para gerenciar a identidade.</p>}
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
      <label htmlFor="operator-url">Origem HTTPS da API<input id="operator-url" type="url" required value={apiUrl} disabled={busy} onChange={e => { setApiUrl(e.target.value); reset() }} /></label>
      <label htmlFor="operator-email">E-mail da conta<input id="operator-email" type="email" required autoComplete="username" value={email} disabled={busy} onChange={e => { setEmail(e.target.value); reset() }} /></label>
      <label htmlFor="operator-password">Senha da conta<input ref={password} id="operator-password" type="password" required autoComplete="off" maxLength={256} disabled={busy} /></label>
      <label htmlFor="operator-version">Versão esperada no servidor<input id="operator-version" type="number" min={0} max={2147483646} required value={version} disabled={busy} onChange={e => { setVersion(Number(e.target.value)); reset() }} /></label>
      <p className="text-sm md:col-span-2">Primeiro cadastro: versão 0. Para rotação, use a versão confirmada pelo servidor. Se uma resposta se perder, a chave ficará pendente; não adivinhe a versão. Consulte o administrador.</p>
      <label htmlFor="operator-account">ID da conta para consulta ou revogação<input id="operator-account" maxLength={128} value={userId} disabled={busy} onChange={e => { setUserId(e.target.value); reset() }} /></label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />Confirmo a origem, conta e alteração da identidade.</label>
      <button disabled={!hasNativeAgent() || busy || !confirmed}>Cadastrar ou rotacionar chave</button>
      <button type="button" disabled={!hasNativeAgent() || busy || !confirmed || !userId.trim() || !email.trim()} onClick={() => void run(true)}>Bloquear localmente e revogar na API</button>
      <button type="button" disabled={!hasNativeAgent() || busy || !userId.trim()} onClick={() => {
        setBusy(true); setError(''); setIdentity(null)
        void operatorIdentityStatus(apiUrl.trim(), userId.trim()).then(setIdentity)
          .catch((e: unknown) => setError(typeof e === 'string' ? e : 'Estado local indisponível.'))
          .finally(() => setBusy(false))
      }}>Consultar estado local</button>
    </form>
    <p>Revogar bloqueia esta identidade local antes de acessar a rede. Falhas mantêm a revogação pendente após reinício. O fechamento de outros computadores ainda depende do contrato do servidor.</p>
    {busy && <p role="status">Processando identidade no Windows…</p>}
    {error && <p role="alert">{error}</p>}
    {identity && <div role="status" className="space-y-2"><p>{identity.origin} · Conta {identity.userId} · Última versão confirmada {identity.version}</p>
      <p>Estado local: {identity.status}</p><code className="block break-all">{identity.fingerprint}</code>
      <p>Chave pública Ed25519 para conferir na outra ponta:</p><code className="block break-all">{identity.publicKey}</code>
      {identity.status.endsWith('PENDING') && <p>Operação não reconciliada; chave bloqueada para uso. Nenhuma sessão foi iniciada.</p>}
    </div>}
  </section>
}
