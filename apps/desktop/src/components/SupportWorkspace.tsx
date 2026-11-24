import { useEffect, useState } from 'react'
import { Square } from 'lucide-react'
import { relayStatus, closeRelay, type RelayStatus } from '../services/relay'
import { errorMessage } from '../services/support'
import { NativeSessionPanel } from './NativeSessionPanel'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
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
  const stateLabels: Record<string, string> = {
    connecting: 'Aguardando a outra ponta',
    handshaking: 'Conferindo as identidades',
    ready: status.cipherReady ? 'Canal cifrado confirmado' : 'Preparando o canal cifrado',
    closing: 'Encerrando',
    closed: 'Atendimento encerrado',
    error: 'Conexão interrompida',
  }
  const isReady = status.state === 'ready' && status.cipherReady
  return <Card as="section" aria-labelledby="support-workspace-title" className="border-domus-accent/40 shadow-md">
    <CardHeader>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="relative flex size-2.5">
              <span className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${isReady ? 'animate-ping bg-domus-success' : 'animate-pulse bg-domus-warning'}`} />
              <span className={`relative inline-flex size-2.5 rounded-full ${isReady ? 'bg-domus-success' : 'bg-domus-warning'}`} />
            </span>
            <CardTitle id="support-workspace-title">Atendimento atual</CardTitle>
            <Badge variant={isReady ? 'success' : 'warning'}>
              {stateLabels[status.state] || 'Conferindo a conexão'}
            </Badge>
          </div>
          <CardDescription id="tutorial-session">Aprovação do pedido não inicia compartilhamento sozinha. O monitor só é liberado pelo Windows.</CardDescription>
        </div>
        <Button size="sm" variant="danger" disabled={busy} onClick={() => { setBusy(true); void closeRelay().then(setStatus).catch(error => setError(errorMessage(error))).finally(() => setBusy(false)) }} className="gap-1.5 font-semibold">
          <Square className="size-3.5" />
          <span id="session-stop">Encerrar atendimento agora</span>
        </Button>
      </div>
    </CardHeader>
    <CardContent className="space-y-3">
      {error && <Alert role="alert" variant="danger">Estado atual não confirmado. Use Encerrar atendimento ou a parada pela bandeja do Windows. {error}</Alert>}
      {!error && isReady && <NativeSessionPanel status={status} onUpdate={setStatus} />}
      {!!status.message && <details className="text-xs text-domus-muted"><summary className="cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent font-medium">Detalhes técnicos da conexão</summary><p className="mt-1.5 font-mono text-[11px] bg-domus-paper/60 p-2 rounded">{status.message}</p></details>}
    </CardContent>
  </Card>
}
