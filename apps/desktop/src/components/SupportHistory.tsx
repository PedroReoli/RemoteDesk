import { useEffect, useRef, useState } from 'react'
import { Activity, Clock, RefreshCw, ShieldCheck } from 'lucide-react'
import { operatorCall, hostCall, eventLabel, errorMessage, type OperatorSession, type HostSnapshot, type SupportEvent } from '../services/support'
import { Alert } from './ui/alert'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'

export function SupportHistory({ apiUrl, session, snapshot, prepared, requestId }: { apiUrl: string; session: OperatorSession | null; snapshot: HostSnapshot | null; prepared: boolean; requestId?: string }) {
  const [operatorEvents, setOperatorEvents] = useState<SupportEvent[] | null>(null)
  const [hostEvents, setHostEvents] = useState<SupportEvent[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const generation = useRef(0)
  useEffect(() => {
    generation.current++; setOperatorEvents(null); setHostEvents(null); setError('')
    if (!prepared && !(session && requestId)) return
    let live = true
    const attempt = generation.current
    void (async () => {
      try {
        if (session && requestId) {
          const events = await operatorCall<SupportEvent[]>(apiUrl, session.accessToken, 'audit', { id: requestId })
          if (live && attempt === generation.current) setOperatorEvents(events)
        }
        if (prepared) {
          const data = await hostCall<HostSnapshot>(apiUrl, 'snapshot')
          if (live && attempt === generation.current) setHostEvents(data.events)
        }
      } catch (error) { if (live && attempt === generation.current) setError(errorMessage(error)) }
    })()
    return () => { live = false }
  }, [apiUrl, session, requestId, prepared])
  async function refresh() {
    if (busy) return; setBusy(true); setError(''); const attempt = generation.current
    try {
      if (session && requestId) {
        const events = await operatorCall<SupportEvent[]>(apiUrl, session.accessToken, 'audit', { id: requestId })
        if (attempt === generation.current) setOperatorEvents(events)
      }
      if (prepared) {
        const data = await hostCall<HostSnapshot>(apiUrl, 'snapshot')
        if (attempt === generation.current) setHostEvents(data.events)
      }
    } catch (error) { if (attempt === generation.current) setError(errorMessage(error)) } finally { setBusy(false) }
  }
  const events = operatorEvents ?? hostEvents ?? snapshot?.events ?? []
  return <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><div><CardTitle>Histórico e auditoria de suporte</CardTitle><CardDescription>{operatorEvents ? 'Eventos do último pedido do prestador.' : 'Eventos deste computador.'} São registros de pedidos e operações, sem conteúdo de tela ou teclas.</CardDescription></div><Button variant="secondary" size="sm" disabled={busy || (!prepared && !(session && requestId))} onClick={() => void refresh()} className="gap-1.5"><RefreshCw className={`size-3.5 ${busy ? 'animate-spin' : ''}`} />{busy ? 'Consultando…' : 'Atualizar histórico'}</Button></div></CardHeader><CardContent className="space-y-4">
    {!events.length && (
      <div className="rounded-xl border border-dashed border-domus-border p-6 text-center">
        <Activity className="mx-auto size-8 text-domus-muted/60 mb-2" />
        <p className="text-sm font-semibold text-domus-ink">Nenhum evento registrado recentemente</p>
        <p className="text-xs text-domus-muted mt-1 max-w-md mx-auto">Gere um convite ou acompanhe um pedido para consultar o histórico estruturado de autorizações e conexões.</p>
      </div>
    )}
    {events.length > 0 && (
      <ol className="divide-y divide-domus-border/60">
        {events.map(e => (
          <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="size-4 text-domus-accent shrink-0" />
              <span className="font-medium text-domus-ink">{eventLabel(e.action)}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-domus-muted">
              <Clock className="size-3 text-domus-muted/70" />
              <time dateTime={e.createdAt}>{new Date(e.createdAt).toLocaleString()}</time>
            </div>
          </li>
        ))}
      </ol>
    )}
    {error && <Alert role="alert" variant="danger">{error}</Alert>}
    <p className="text-xs text-domus-muted">O registro de conexões audita os atos de autorização e protocolo sem jamais armazenar ou inspecionar pixels de tela.</p>
  </CardContent></Card>
}
