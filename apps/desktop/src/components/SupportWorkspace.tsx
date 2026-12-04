import { useEffect, useRef, useState } from 'react'
import { Square } from 'lucide-react'
import { relayStatus, closeRelay, type RelayStatus } from '../services/relay'
import { errorMessage } from '../services/support'
import { NativeSessionPanel } from './NativeSessionPanel'
import { SupportFailure } from './SupportFailure'
import { SupportConnectionDiagram } from './SupportComputer'
import type { UiDiagnostic } from '../types/uiEvents'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'

export function SupportWorkspace({ initial, peerName, onCipherChange, onDiagnostic, onCopyDiagnostics }: {
  initial: RelayStatus
  peerName?: string
  onCipherChange: (value: boolean | null) => void
  onDiagnostic?: UiDiagnostic
  onCopyDiagnostics?: (requestId?: string) => void
}) {
  const [status, setStatus] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [stopRequested, setStopRequested] = useState(false)
  const stopRevision = useRef(0)
  useEffect(() => {
    onDiagnostic?.('relay_state', status.state === 'error' ? 'failed' : 'succeeded', { state: status.state })
  }, [status.state, onDiagnostic])
  useEffect(() => {
    setStatus(initial); setError(''); let live = true; let pending = false; let pollFailed = false
    const poll = async () => {
      if (pending) return; pending = true
      const revision = stopRevision.current
      try {
        const current = await relayStatus()
        if (live && revision === stopRevision.current) {
          setStatus(current)
          pollFailed = false
          if (revision === 0 || current.state === 'closed') setError('')
        }
      } catch (error) {
        if (live && revision === stopRevision.current) {
          if (!pollFailed) onDiagnostic?.('ipc_error', 'failed', { stage: 'relay_status' })
          pollFailed = true
          setError(errorMessage(error))
          void closeRelay().catch(() => {})
        }
      } finally { pending = false }
    }
    void poll(); const t = window.setInterval(() => void poll(), 1000)
    return () => { live = false; window.clearInterval(t) }
  }, [initial, onDiagnostic])
  const isReady = !error && !stopRequested && status.state === 'ready' && status.cipherReady === true
  const connecting = !error && !stopRequested && (status.state === 'connecting' || status.state === 'handshaking' || status.state === 'ready')
  const cipherState = isReady ? true : connecting ? false : null
  useEffect(() => onCipherChange(cipherState), [cipherState, onCipherChange])
  const stateLabels: Record<RelayStatus['state'], string> = {
    connecting: 'Aguardando a outra ponta',
    handshaking: 'Conferindo as identidades',
    ready: status.cipherReady ? 'Canal cifrado confirmado' : 'Preparando o canal cifrado',
    closing: 'Encerrando',
    closed: 'Atendimento encerrado',
    error: 'Conexão interrompida',
  }
  const label = error ? 'Conexão não confirmada' : stopRequested && status.state !== 'closed' ? 'Encerrando atendimento' : stateLabels[status.state]
  const stopAvailable = !!error || status.state !== 'closed'
  async function stop() {
    setStopRequested(true)
    setBusy(true)
    setError('')
    stopRevision.current++
    onDiagnostic?.('relay_stop', 'started')
    try {
      setStatus(await closeRelay())
      onDiagnostic?.('relay_stop', 'succeeded')
    } catch (error) {
      setError(errorMessage(error))
      onDiagnostic?.('relay_stop', 'failed')
    } finally {
      setBusy(false)
    }
  }
  return <Card as="section" aria-labelledby="support-workspace-title" className="domus-motion-enter border-domus-accent/40 shadow-md">
    <CardHeader>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="relative flex size-2.5">
              <span className={`relative inline-flex size-2.5 rounded-full ${isReady ? 'bg-domus-success' : 'bg-domus-warning'}`} />
            </span>
            <CardTitle id="support-workspace-title">Atendimento atual</CardTitle>
            <Badge id="tutorial-session" role="status" variant={isReady ? 'success' : error ? 'danger' : stopAvailable ? 'warning' : 'neutral'}>
              {label}
            </Badge>
          </div>
          <CardDescription>Aprovação do pedido não inicia compartilhamento sozinha. O monitor só é liberado pelo Windows.</CardDescription>
        </div>
        {!isReady && <Button id="session-stop" size="sm" variant="danger" disabled={busy || !stopAvailable} onClick={() => void stop()} className="gap-1.5 font-semibold">
          <Square className="size-3.5" aria-hidden="true" />
          Encerrar sessão
        </Button>}
      </div>
    </CardHeader>
    <CardContent className="space-y-3">
      {connecting && !isReady && <SupportConnectionDiagram peer={peerName || (status.role === 'agent' ? 'Computador do prestador' : 'Computador atendido')} />}
      {(error || status.state === 'error' || (!isReady && status.nativeError)) && <SupportFailure requestId={initial.requestId} onCopy={onCopyDiagnostics}>
        {error ? 'Estado atual não confirmado. Use Encerrar atendimento ou a parada pela bandeja do Windows.'
          : status.nativeError ? 'O compartilhamento foi interrompido. Confira o aplicativo no computador atendido.'
            : 'A conexão foi interrompida. Confira a rede nas duas pontas antes de tentar novamente.'}
      </SupportFailure>}
      {!error && isReady && <NativeSessionPanel status={status} onUpdate={setStatus} onDiagnostic={onDiagnostic} onCopyDiagnostics={onCopyDiagnostics} peerName={peerName} onStop={() => void stop()} />}
      {!!status.message && <details className="text-xs text-domus-muted"><summary className="cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent font-medium">Detalhes técnicos da conexão</summary><p className="mt-1.5 font-mono text-[11px] bg-domus-paper/60 p-2 rounded">{status.message}</p></details>}
    </CardContent>
  </Card>
}
