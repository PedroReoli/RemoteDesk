import { useEffect, useState } from 'react'
import { relayStatus, closeRelay, type RelayStatus } from '../services/relay'
import { errorMessage } from '../services/support'
import { NativeSessionPanel } from './NativeSessionPanel'
import { Alert } from './ui/alert'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'

export function SupportWorkspace({ initial }: { initial: RelayStatus }) {
  const [status, setStatus] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setStatus(initial); setError(''); let live = true; let pending = false
    const poll = async () => {
      if (pending) return; pending = true
      try { const current = await relayStatus(); if (live) { setStatus(current); setError('') } }
      catch (error) { if (live) { setError(errorMessage(error)); void closeRelay().catch(() => {}) } } finally { pending = false }
    }
    void poll(); const t = window.setInterval(() => void poll(), 1000)
    return () => { live = false; window.clearInterval(t) }
  }, [initial])
  const stateLabels: Record<string, string> = { connecting: 'Aguardando a outra ponta', handshaking: 'Conferindo as identidades', ready: status.cipherReady ? 'Canal cifrado confirmado' : 'Preparando o canal cifrado', closing: 'Encerrando', closed: 'Atendimento encerrado', error: 'Conexão interrompida' }
  return <Card as="section" aria-labelledby="support-workspace-title"><CardHeader><CardTitle id="support-workspace-title">Atendimento atual</CardTitle><CardDescription>{stateLabels[status.state] || 'Conferindo a conexão'}. Aprovação do pedido não inicia compartilhamento sozinha.</CardDescription></CardHeader><CardContent className="space-y-4">
    <Button variant="danger" disabled={busy} onClick={() => { setBusy(true); void closeRelay().then(setStatus).catch(error => setError(errorMessage(error))).finally(() => setBusy(false)) }}>Encerrar atendimento agora</Button>
    {error && <Alert role="alert" variant="danger">Estado atual não confirmado. Use Encerrar atendimento ou a parada pela bandeja do Windows. {error}</Alert>}
    {!error && status.state === 'ready' && status.cipherReady && <NativeSessionPanel status={status} onUpdate={setStatus} />}
    {!!status.message && <details><summary className="cursor-pointer rounded text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">Detalhes da conexão</summary><p className="mt-2 text-sm text-domus-muted">{status.message}</p></details>}
  </CardContent></Card>
}
