import { useEffect, useState } from 'react'
import { MonitorOff, Radio, ShieldAlert, Square } from 'lucide-react'
import { hasNativeAgent } from '../services/agentPairing'
import { relayStatus, closeRelay, type RelayStatus } from '../services/relay'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

function visualState(status: RelayStatus) {
  return JSON.stringify([status.state, status.nativeError, status.nativeActive, status.viewOpen, status.live, status.operatorId, status.scope])
}

export function NativeSessionIndicator() {
  const [status, setStatus] = useState<RelayStatus | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    if (!hasNativeAgent()) return
    let mounted = true, pending = false
    const poll = async () => {
      if (pending) return; pending = true
      try {
        const s = await relayStatus()
        if (mounted) {
          setStatus(previous => previous && visualState(previous) === visualState(s) ? previous : s)
          setUnavailable(false)
        }
      }
      catch { if (mounted) setUnavailable(true) }
      finally { pending = false }
    }
    void poll(); const timer = window.setInterval(() => void poll(), 500)
    return () => { mounted = false; window.clearInterval(timer) }
  }, [])
  if (!hasNativeAgent()) return null
  const active = status && !['closed', 'error'].includes(status.state)
  if (!unavailable && !status?.nativeError && !status?.nativeActive && !status?.viewOpen && !active) return null
  return <Alert as="section" aria-label="Indicador nativo de sessão" variant={unavailable || status?.nativeError ? 'danger' : status?.nativeActive ? 'success' : 'info'} className="flex min-h-[56px] flex-wrap items-start gap-3">
    <div className="flex min-w-0 flex-1 items-center gap-2.5">
      {unavailable || status?.nativeError ? <ShieldAlert aria-hidden="true" className="size-4 shrink-0 text-domus-danger" /> : status?.nativeActive ? <Radio aria-hidden="true" className="size-4 shrink-0 text-domus-success" /> : <MonitorOff aria-hidden="true" className="size-4 shrink-0 text-domus-accent" />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold"><span>Sessão nativa</span><Badge variant={status?.nativeActive ? 'success' : unavailable ? 'danger' : 'neutral'}>{status?.nativeActive ? 'Ativa' : unavailable ? 'Indisponível' : 'Inativa'}</Badge><span className="font-normal text-domus-muted" role={unavailable ? 'alert' : 'status'}>{unavailable ? 'Estado nativo indisponível. Feche o canal se houver dúvida.' : status?.nativeActive ? status.live ? `Compartilhamento local ativo · Operador ${status.operatorId} · ${status.scope === 'CONTROL' ? 'Controle permitido' : 'Somente visualização'}` : 'Canal interrompido; encerrando operações nativas. Confira o host.' : status?.viewOpen ? 'Visualização remota aberta' : 'Sem compartilhamento nativo confirmado na última consulta.'}</span></div>
        {status?.nativeError && <p role="alert" className="mt-1 text-xs">IO nativo encerrado: {status.nativeError}</p>}
      </div>
    </div>
    {(active || unavailable) && <Button size="sm" variant="danger" onClick={() => void closeRelay().then(setStatus).catch(() => setUnavailable(true))}><Square aria-hidden="true" />Encerrar</Button>}
  </Alert>
}
