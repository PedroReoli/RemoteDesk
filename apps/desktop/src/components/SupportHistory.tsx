import { useCallback, useMemo, useState } from 'react'
import { Activity, Clock, RefreshCw, ShieldCheck } from 'lucide-react'
import { useSupportQuery } from '../hooks/useSupportQuery'
import { operatorCall, hostCall, eventLabel, type OperatorSession, type HostSnapshot, type SupportEvent } from '../services/support'
import { EmptyState } from './feedback/EmptyState'
import { LoadingState } from './feedback/LoadingState'
import { Alert } from './ui/alert'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'

type HistorySource = 'computer' | 'request'

export function SupportHistory({ apiUrl, session, prepared, requestId }: {
  apiUrl: string
  session: OperatorSession | null
  prepared: boolean
  requestId?: string
}) {
  const token = session?.accessToken
  const [selected, setSelected] = useState<HistorySource | null>(null)
  const [search, setSearch] = useState('')
  const loadRequest = useMemo(() => token && requestId
    ? () => operatorCall<SupportEvent[]>(apiUrl, token, 'audit', { id: requestId })
    : null, [apiUrl, token, requestId])
  const loadComputer = useCallback(async () => (await hostCall<HostSnapshot>(apiUrl, 'snapshot')).events, [apiUrl])
  const hasRequest = loadRequest !== null
  const request = useSupportQuery(loadRequest)
  const computer = useSupportQuery(prepared ? loadComputer : null)
  const hasBoth = prepared && hasRequest
  const source = hasRequest && (!prepared || selected !== 'computer') ? 'request' : 'computer'
  const { state, reload } = source === 'request' ? request : computer
  const events = state.status === 'success' ? state.data : []
  const query = search.trim().toLocaleLowerCase('pt-BR')
  const visibleEvents = events
    .filter(event => eventLabel(event.action).toLocaleLowerCase('pt-BR').includes(query))
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))

  return (
    <Card as="section" aria-labelledby="support-history-title" className="shadow-none">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle id="support-history-title" className="text-base">Atendimentos e autorizações</CardTitle>
            <CardDescription>Pedidos, permissões e conexões registrados pelo RemoteDesk.</CardDescription>
          </div>
          <Button type="button" variant="secondary" size="sm" disabled={state.status === 'idle' || state.status === 'loading'} onClick={reload}>
            <RefreshCw className="size-4" aria-hidden="true" />
            Atualizar histórico
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {hasBoth ? (
          <div role="group" aria-label="Fonte do histórico" className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant={source === 'computer' ? 'secondary' : 'ghost'} aria-pressed={source === 'computer'} onClick={() => setSelected('computer')}>Este computador</Button>
            <Button type="button" size="sm" variant={source === 'request' ? 'secondary' : 'ghost'} aria-pressed={source === 'request'} onClick={() => setSelected('request')}>Último pedido do prestador</Button>
          </div>
        ) : state.status !== 'idle' && (
          <p className="text-xs font-medium text-domus-muted">{source === 'request' ? 'Último pedido do prestador' : 'Este computador'}</p>
        )}
        {state.status === 'idle' && <EmptyState icon={Activity} title="Nenhum histórico para consultar" description="Gere um código em Receber suporte ou acompanhe um pedido em Prestar suporte." />}
        {state.status === 'loading' && <LoadingState>Consultando o histórico…</LoadingState>}
        {state.status === 'error' && (
          <Alert role="alert" variant="danger" className="domus-motion-enter">
            Não foi possível consultar o histórico. {state.message} Selecione Atualizar histórico para tentar novamente.
          </Alert>
        )}
        {state.status === 'success' && !events.length && <EmptyState icon={Activity} title="Nenhum evento registrado" description="Os eventos de autorização e conexão aparecerão aqui à medida que ocorrerem." />}
        {events.length > 0 && (
          <label className="flex max-w-md flex-col gap-1.5 text-sm font-medium">
            Buscar no histórico
            <input type="search" className="rounded-lg border border-domus-border bg-domus-surface px-3 py-2" value={search} onChange={event => setSearch(event.target.value)} placeholder="Ex.: aprovado" />
          </label>
        )}
        {events.length > 0 && visibleEvents.length === 0 && <p role="status" className="text-sm text-domus-muted">Nenhum evento corresponde à busca.</p>}
        {visibleEvents.length > 0 && (
          <ol aria-label="Eventos de suporte" className="domus-history-list domus-motion-enter">
            {visibleEvents.map(event => (
              <li key={event.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
                <span className="flex min-w-0 items-center gap-2 font-medium text-domus-ink">
                  <ShieldCheck className="size-4 shrink-0 text-domus-accent" aria-hidden="true" />
                  {eventLabel(event.action)}
                </span>
                <span className="flex items-center gap-1.5 text-xs text-domus-muted">
                  <Clock className="size-3" aria-hidden="true" />
                  <time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString('pt-BR')}</time>
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}
