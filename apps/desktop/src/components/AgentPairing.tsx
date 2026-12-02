import { ConfirmAction } from './ui/confirm-action'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { acceptAgentInvitation, authenticateAgent, clearAgentAuth, hasNativeAgent, prepareAgentIdentity, type LocalAgentIdentity } from '../services/agentPairing'
import { getApiUrl } from '../services/apiClient'
import { Alert } from './ui/alert'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'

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
  return <Card as="section" aria-labelledby="pair-title">
    <CardHeader><CardTitle id="pair-title">Parear este agente Windows</CardTitle><CardDescription>Use um convite de uso único recebido por canal seguro. Parear comprova identidade; não autoriza captura, sessão ou comandos remotos.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
    {!native && <Alert role="status" variant="warning">Use o aplicativo Windows instalado. O navegador não cria nem simula uma identidade.</Alert>}
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
      <Label htmlFor="pair-url">Origem da API<Input id="pair-url" type="url" required value={apiUrl} disabled={busy}
        onChange={(e) => { setApiUrl(e.target.value); setResult(''); setConsent(false); setLocalIdentity(null) }} /></Label>
      <Label htmlFor="pair-device">ID do dispositivo do convite<Input id="pair-device" required maxLength={128} value={deviceId} disabled={busy}
        onChange={(e) => { setDeviceId(e.target.value); setResult(''); setConsent(false); setLocalIdentity(null) }} /></Label>
      <Button type="button" variant="secondary" disabled={!native || busy || !deviceId.trim() || !apiUrl.trim()} onClick={() => {
        setBusy(true); setError(''); setConsent(false); setLocalIdentity(null)
        void prepareAgentIdentity(apiUrl.trim(), deviceId.trim()).then(setLocalIdentity)
          .catch((e: unknown) => setError(typeof e === 'string' ? e : 'Não foi possível preparar a identidade local.'))
          .finally(() => setBusy(false))
      }}>Preparar e mostrar fingerprint local</Button>
      {localIdentity && <div className="space-y-2 md:col-span-2">
        <p>API: {localIdentity.origin} · Dispositivo: {localIdentity.deviceId}</p>
        <p>Fingerprint SHA-256 da chave pública SPKI DER:</p>
        <code className="block break-all" data-testid="local-fingerprint">{localIdentity.fingerprint}</code>
        <p>Chave pública Ed25519 para conferir na outra ponta:</p><code className="block break-all">{localIdentity.publicKey}</code>
        <p>Compare este valor com o administrador por canal autenticado. A janela nativa do Windows repetirá os dados antes de enviar o convite.</p>
      </div>}
      <Label htmlFor="pair-invitation">ID do convite<Input id="pair-invitation" required maxLength={36} value={invitationId} disabled={busy}
        onChange={(e) => setInvitationId(e.target.value)} /></Label>
      <Label htmlFor="pair-token">Token do convite<Input ref={tokenRef} id="pair-token" type="password" autoComplete="off" required maxLength={43} disabled={busy} /></Label>
      <Label className="flex items-center gap-2 md:col-span-2"><Checkbox checked={consent} disabled={busy || !localIdentity}
        onChange={(e) => setConsent(e.target.checked)} />Comparei o fingerprint, a API e o dispositivo com o administrador por canal autenticado.</Label>
      <Button disabled={!native || busy || !consent || !localIdentity}>Aceitar convite e verificar identidade</Button>
      <Button type="button" variant="secondary" disabled={!native || busy || !deviceId.trim() || !apiUrl.trim()} onClick={() => void run(false)}>Verificar identidade existente</Button>
      <ConfirmAction variant="outline" disabled={!native || busy} heading="Limpar autenticação local?" consequence="A sessão autenticada será removida deste computador. A chave protegida será preservada e você poderá autenticar a identidade novamente." onConfirm={() => {
        setBusy(true)
        void clearAgentAuth().then(() => { setResult('Autenticação local limpa. A chave protegida foi preservada.'); setExpiresAt(0); setError('') })
          .catch(() => setError('Não foi possível limpar a autenticação local.')).finally(() => setBusy(false))
      }}>Limpar autenticação local</ConfirmAction>
    </form>
    {busy && <p role="status">Verificando identidade…</p>}
    {result && <p role="status">{result}</p>}
    {error && <Alert role="alert" variant="danger">{error}</Alert>}
    </CardContent>
  </Card>
}
