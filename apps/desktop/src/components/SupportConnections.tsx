import { ConfirmAction } from './ui/confirm-action'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Laptop, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { useSupportQuery } from '../hooks/useSupportQuery'
import { operatorCall, scopeLabel, errorMessage, type OperatorSession, type SupportResult, type TrustedConnection } from '../services/support'
import { EmptyState } from './feedback/EmptyState'
import { LoadingState } from './feedback/LoadingState'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'

type ConnectionAction = 'request' | 'forget'
type ConnectionNotice = { kind: 'error' | 'success'; message: string }
type Loader = () => Promise<TrustedConnection[]>

export function SupportConnections({ apiUrl, session, onResult, hasActiveRequest }: {
  apiUrl: string
  session: OperatorSession | null
  onResult: (result: SupportResult) => void
  hasActiveRequest: boolean
}) {
  const token = session?.accessToken
  const load = useMemo(() => token ? () => operatorCall<TrustedConnection[]>(apiUrl, token, 'connections') : null, [apiUrl, token])
  const { state, reload } = useSupportQuery(load)
  const currentLoad = useRef(load)
  currentLoad.current = load
  useEffect(() => {
    currentLoad.current = load
    return () => { currentLoad.current = null }
  }, [load])
  const inFlight = useRef<Loader | null>(null)
  const [mutation, setMutation] = useState<{ load: Loader; action: ConnectionAction } | null>(null)
  const [notice, setNotice] = useState<{ load: Loader; value: ConnectionNotice } | null>(null)
  const action = mutation?.load === load ? mutation.action : null
  const feedback = notice?.load === load ? notice.value : null
  const busy = state.status === 'loading' || action !== null

  async function apply(connection: TrustedConnection, next: ConnectionAction) {
    if (!load || !token || state.status !== 'success' || inFlight.current === load || (next === 'request' && hasActiveRequest)) return
    inFlight.current = load
    setMutation({ load, action: next })
    setNotice(null)
    try {
      if (next === 'request') {
        const result = await operatorCall<SupportResult>(apiUrl, token, next, { id: connection.id })
        if (currentLoad.current === load) onResult(result)
      } else {
        await operatorCall(apiUrl, token, next, { id: connection.id })
        if (currentLoad.current === load) {
          reload()
          setNotice({ load, value: { kind: 'success', message: 'Vínculo recorrente revogado.' } })
        }
      }
    } catch (error) {
      if (currentLoad.current === load) setNotice({ load, value: { kind: 'error', message: errorMessage(error) } })
    } finally {
      if (inFlight.current === load) inFlight.current = null
      setMutation(current => current?.load === load ? null : current)
    }
  }

  return (
    <Card as="section" aria-labelledby="connections-title">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle id="connections-title">Vínculos recorrentes</CardTitle>
            <CardDescription>Cada novo atendimento precisa de aprovação da pessoa atendida no Windows.</CardDescription>
          </div>
          {load && (
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => { setNotice(null); reload() }}>
              <RefreshCw className="size-4" aria-hidden="true" />
              Atualizar autorizações
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {state.status === 'idle' && <EmptyState icon={Laptop} title="Entre para consultar suas autorizações" description="Abra Prestar suporte e entre com sua conta." />}
        {state.status === 'loading' && <LoadingState>Consultando computadores autorizados…</LoadingState>}
        {state.status === 'error' && <Alert role="alert" variant="danger" className="domus-motion-enter">Não foi possível consultar as autorizações. {state.message} Selecione Atualizar autorizações para tentar novamente.</Alert>}
        {state.status === 'success' && state.data.length === 0 && <EmptyState icon={Laptop} title="Nenhum computador vinculado" description="Peça um convite para prestador recorrente. O computador aparece após a primeira aprovação local." />}
        {hasActiveRequest && state.status === 'success' && state.data.length > 0 && <Alert>Já existe um pedido ativo. Consulte-o em Prestar suporte antes de solicitar outro.</Alert>}
        {action && <LoadingState>{action === 'request' ? 'Enviando pedido…' : 'Revogando vínculo…'}</LoadingState>}
        {feedback && <Alert role={feedback.kind === 'error' ? 'alert' : 'status'} variant={feedback.kind === 'error' ? 'danger' : 'success'} className="domus-motion-enter">{feedback.message}</Alert>}
        {state.status === 'success' && state.data.length > 0 && (
          <ul aria-label="Computadores com vínculo recorrente" className="domus-motion-enter divide-y divide-domus-border">
            {state.data.map(connection => (
              <li key={connection.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-start gap-3">
                  <Laptop className="mt-0.5 size-5 shrink-0 text-domus-accent" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold [overflow-wrap:anywhere]">{connection.hostname}</span>
                      <Badge variant={connection.scope === 'CONTROL' ? 'warning' : 'info'}>{scopeLabel(connection.scope)}</Badge>
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-domus-muted"><ShieldCheck className="size-3.5 shrink-0 text-domus-success" aria-hidden="true" /> Aprovação local obrigatória</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" disabled={busy || hasActiveRequest} aria-label={`Pedir autorização para ${connection.hostname}`} onClick={() => void apply(connection, 'request')}>
                    Pedir autorização <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Button>
                  <ConfirmAction variant="ghost" size="sm" disabled={busy} aria-label={`Revogar vínculo de ${connection.hostname}`} heading="Revogar vínculo recorrente?" consequence="O vínculo será removido e novos pedidos por ele serão bloqueados. Para voltar a atender este computador por vínculo, solicite um novo convite." onConfirm={() => void apply(connection, 'forget')}>
                    <Trash2 className="size-3.5" aria-hidden="true" /> Revogar vínculo
                  </ConfirmAction>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
