import { useEffect, useState } from 'react'
import { hasNativeAgent } from '../services/agentPairing'
import { relayStatus, closeRelay, type RelayStatus } from '../services/relay'
export function NativeSessionIndicator() {
  const [status, setStatus] = useState<RelayStatus | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    if (!hasNativeAgent()) return
    let mounted = true, pending = false
    const poll = async () => {
      if (pending) return; pending = true
      try { const s = await relayStatus(); if (mounted) { setStatus(s); setUnavailable(false) } }
      catch { if (mounted) setUnavailable(true) }
      finally { pending = false }
    }
    void poll(); const timer = window.setInterval(() => void poll(), 500)
    return () => { mounted = false; window.clearInterval(timer) }
  }, [])
  if (!hasNativeAgent()) return null
  const active = status && !['closed', 'error'].includes(status.state)
  return <section aria-label="Indicador nativo de sessão" className="mt-3 space-y-2 rounded-lg border border-domus-border p-3">
    {status?.nativeError && <p role="alert">IO nativo encerrado: {status.nativeError}</p>}
    <p role={unavailable ? 'alert' : 'status'}>{unavailable ? 'Estado nativo indisponível. Feche o canal se houver dúvida.' : status?.nativeActive ? status.live ? `Compartilhamento local ativo · Operador ${status.operatorId} · ${status.scope === 'CONTROL' ? 'Controle permitido' : 'Somente visualização'}` : 'Canal interrompido; encerrando operações nativas. Confira o host.' : status?.viewOpen ? 'Visualização remota aberta' : 'Sem compartilhamento nativo confirmado na última consulta.'}</p>
    {(active || unavailable) && <button onClick={() => void closeRelay().then(setStatus).catch(() => setUnavailable(true))}>Encerrar canal e operações nativas</button>}
  </section>
}
