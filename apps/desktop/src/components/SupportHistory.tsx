import { useEffect, useRef, useState } from 'react'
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
  return <Card><CardHeader><CardTitle>Histórico de suporte</CardTitle><CardDescription>{operatorEvents ? 'Eventos do último pedido do prestador.' : 'Eventos deste computador.'} São registros de pedidos e operações, sem conteúdo de tela ou teclas.</CardDescription></CardHeader><CardContent className="space-y-4"><Button variant="secondary" disabled={busy || (!prepared && !(session && requestId))} onClick={() => void refresh()}>{busy ? 'Consultando…' : 'Atualizar histórico'}</Button>{!events.length && <p className="text-sm text-domus-muted">Nenhum evento carregado. Gere um convite ou acompanhe um pedido para consultar o histórico.</p>}<ol className="divide-y divide-domus-border">{events.map(e => <li key={e.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{eventLabel(e.action)}</span><time className="text-domus-muted" dateTime={e.createdAt}>{new Date(e.createdAt).toLocaleString()}</time></li>)}</ol>{error && <Alert role="alert" variant="danger">{error}</Alert>}<p className="text-sm text-domus-muted">Um evento de conexão não comprova, sozinho, que a outra pessoa recebeu imagem ou executou uma ação.</p></CardContent></Card>
}
