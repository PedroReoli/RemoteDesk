import { useEffect, useRef, useState, type FormEvent } from 'react'
import { acceptAgentInvitation, authenticateAgent, clearAgentAuth, hasNativeAgent, prepareAgentIdentity, type LocalAgentIdentity } from '../services/agentPairing'
import { getApiUrl } from '../services/apiClient'

export function AgentPairing() {
  const [apiUrl, setApiUrl] = useState(getApiUrl)
  const [deviceId, setDeviceId] = useState('')
  const [invitationId, setInvitationId] = useState('')
  const tokenRef = useRef<HTMLInputElement>(null)
  const [consent, setConsent] = useState(false)
  const [localIdentity, setLocalIdentity] = useState<LocalAgentIdentity | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [expiresAt, setExpiresAt] = useState(0)
  const native = hasNativeAgent()
  useEffect(() => {
    if (!expiresAt) return
    const timer = window.setTimeout(() => {
      setResult('Verificação expirada. Verifique novamente para consultar a identidade atual.')
      setExpiresAt(0)
    }, Math.max(0, expiresAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [expiresAt])
  async function run(accept: boolean) {
    if (busy) return
    if (accept && (!consent || !localIdentity)) { setError('Prepare a identidade e confira o fingerprint antes de aceitar o convite.'); return }
    const token = tokenRef.current?.value || ''
    if (tokenRef.current) tokenRef.current.value = ''
    setBusy(true); setError(''); setResult(''); setExpiresAt(0)
    try {
      const identity = accept
        ? await acceptAgentInvitation(apiUrl.trim(), deviceId.trim(), invitationId.trim(), token.trim(), localIdentity!.fingerprint)
        : await authenticateAgent(apiUrl.trim(), deviceId.trim())
      setResult(`Identidade de ${identity.deviceId} verificada agora. Fingerprint SHA-256: ${identity.fingerprint}. Acesso remoto continua bloqueado.`)
      setExpiresAt(Date.now() + identity.expiresIn * 1000)
      setInvitationId('')
    } catch (e) {
      // Native errors are intentionally sanitized; invitation/token never appear here.
      setError(typeof e === 'string' ? e : e instanceof Error ? e.message : 'Não foi possível verificar a identidade.')
    } finally { setBusy(false) }
  }
  function submit(e: FormEvent) { e.preventDefault(); void run(true) }
  return <section aria-labelledby="pair-title" className="space-y-4 rounded-xl border border-domus-border bg-domus-surface p-4">
    <h2 id="pair-title" className="text-xl font-bold">Parear este agente Windows</h2>
    <p>Receba do administrador o ID e token de um convite de uso único, válido por cinco minutos, por um canal seguro.
      Confira a origem da API e o dispositivo antes de aceitar. Nenhum convite é enviado automaticamente.</p>
    <p>A chave privada fica protegida no Windows. Parear comprova a identidade; não autoriza captura, sessão ou comandos remotos.</p>
    {!native && <p role="status">Use o aplicativo Windows instalado. O navegador não cria nem simula uma identidade.</p>}
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
      <label htmlFor="pair-url">Origem da API<input id="pair-url" type="url" required value={apiUrl} disabled={busy}
        onChange={(e) => { setApiUrl(e.target.value); setResult(''); setConsent(false); setLocalIdentity(null) }} /></label>
      <label htmlFor="pair-device">ID do dispositivo do convite<input id="pair-device" required maxLength={128} value={deviceId} disabled={busy}
        onChange={(e) => { setDeviceId(e.target.value); setResult(''); setConsent(false); setLocalIdentity(null) }} /></label>
      <button type="button" disabled={!native || busy || !deviceId.trim() || !apiUrl.trim()} onClick={() => {
        setBusy(true); setError(''); setConsent(false); setLocalIdentity(null)
        void prepareAgentIdentity(apiUrl.trim(), deviceId.trim()).then(setLocalIdentity)
          .catch((e: unknown) => setError(typeof e === 'string' ? e : 'Não foi possível preparar a identidade local.'))
          .finally(() => setBusy(false))
      }}>Preparar e mostrar fingerprint local</button>
      {localIdentity && <div className="space-y-2 md:col-span-2">
        <p>API: {localIdentity.origin} · Dispositivo: {localIdentity.deviceId}</p>
        <p>Fingerprint SHA-256 da chave pública SPKI DER:</p>
        <code className="block break-all" data-testid="local-fingerprint">{localIdentity.fingerprint}</code>
        <p>Chave pública Ed25519 para conferir na outra ponta:</p><code className="block break-all">{localIdentity.publicKey}</code>
        <p>Compare este valor com o administrador por canal autenticado. A janela nativa do Windows repetirá os dados antes de enviar o convite.</p>
      </div>}
      <label htmlFor="pair-invitation">ID do convite<input id="pair-invitation" required maxLength={36} value={invitationId} disabled={busy}
        onChange={(e) => setInvitationId(e.target.value)} /></label>
      <label htmlFor="pair-token">Token do convite<input ref={tokenRef} id="pair-token" type="password" autoComplete="off" required maxLength={43} disabled={busy} /></label>
      <label className="flex items-center gap-2 md:col-span-2"><input type="checkbox" checked={consent} disabled={busy || !localIdentity}
        onChange={(e) => setConsent(e.target.checked)} />Comparei o fingerprint, a API e o dispositivo com o administrador por canal autenticado.</label>
      <button disabled={!native || busy || !consent || !localIdentity}>Aceitar convite e verificar identidade</button>
      <button type="button" disabled={!native || busy || !deviceId.trim() || !apiUrl.trim()} onClick={() => void run(false)}>Verificar identidade existente</button>
      <button type="button" disabled={!native || busy} onClick={() => {
        setBusy(true)
        void clearAgentAuth().then(() => { setResult('Autenticação local limpa. A chave protegida foi preservada.'); setExpiresAt(0); setError('') })
          .catch(() => setError('Não foi possível limpar a autenticação local.')).finally(() => setBusy(false))
      }}>Limpar autenticação local</button>
    </form>
    {busy && <p role="status">Verificando identidade…</p>}
    {result && <p role="status">{result}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}
