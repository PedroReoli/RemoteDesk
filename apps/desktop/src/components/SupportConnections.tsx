import { useEffect, useRef, useState } from 'react'
import { Laptop, RefreshCw, Trash2, ShieldCheck, ArrowRight } from 'lucide-react'
import { operatorCall, scopeLabel, errorMessage, type OperatorSession, type SupportResult, type TrustedConnection } from '../services/support'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'

export function SupportConnections({ apiUrl, session, onResult, hasActiveRequest }: { apiUrl: string; session: OperatorSession | null; onResult: (r: SupportResult) => void; hasActiveRequest: boolean }) {
  const [connections, setConnections] = useState<TrustedConnection[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const identity = useRef({ apiUrl, token: session?.accessToken }); identity.current = { apiUrl, token: session?.accessToken }
  useEffect(() => {
    setConnections(null); setError('')
    if (!session) return
    let live = true
    const token = session.accessToken
    void operatorCall<TrustedConnection[]>(apiUrl, token, 'connections')
      .then(rows => { if (live && identity.current.apiUrl === apiUrl && identity.current.token === token) setConnections(rows) })
      .catch(error => { if (live) setError(errorMessage(error)) })
    return () => { live = false }
  }, [apiUrl, session])
  async function refresh() {
    if (!session || busy) return; setBusy(true); setError('')
    try { const rows = await operatorCall<TrustedConnection[]>(apiUrl, session.accessToken, 'connections'); if (identity.current.apiUrl === apiUrl && identity.current.token === session.accessToken) setConnections(rows) }
    catch (error) { setError(errorMessage(error)) } finally { setBusy(false) }
  }
  return <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><div><CardTitle>Computadores autorizados</CardTitle><CardDescription>Vínculos recorrentes aprovados pela pessoa atendida. Cada novo atendimento exige outra aprovação local no Windows.</CardDescription></div>{session && <Button variant="secondary" size="sm" disabled={busy} onClick={() => void refresh()} className="gap-1.5"><RefreshCw className={`size-3.5 ${busy ? 'animate-spin' : ''}`} />{busy ? 'Consultando…' : 'Atualizar autorizações'}</Button>}</div></CardHeader><CardContent className="space-y-4">
    {!session ? <p className="text-sm text-domus-muted">Entre em Prestar suporte para consultar suas autorizações.</p> : <>
      {connections === null && <p className="text-sm text-domus-muted">Atualize para consultar as autorizações da sua conta.</p>}
      {connections?.length === 0 && (
        <div className="rounded-xl border border-dashed border-domus-border p-6 text-center">
          <Laptop className="mx-auto size-8 text-domus-muted/60 mb-2" />
          <p className="text-sm font-semibold text-domus-ink">Nenhum computador vinculado ainda</p>
          <p className="text-xs text-domus-muted mt-1 max-w-md mx-auto">Peça à pessoa atendida para gerar um convite do tipo "Autorizar prestador recorrente". Após a primeira aprovação dela, o computador aparecerá aqui para conexões diretas.</p>
        </div>
      )}
      {connections && connections.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-1">
          {connections.map(c => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-domus-border bg-domus-paper/40 p-4 transition-colors hover:border-domus-accent/40">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-domus-surface border border-domus-border text-domus-accent">
                  <Laptop className="size-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-domus-ink">{c.hostname}</p>
                    <Badge variant={c.scope === 'CONTROL' ? 'warning' : 'info'} className="text-[10px]">
                      {scopeLabel(c.scope)}
                    </Badge>
                  </div>
                  <p className="text-xs text-domus-muted mt-0.5 flex items-center gap-1.5">
                    <ShieldCheck className="size-3 text-emerald-500" />
                    Vínculo permanente · Aprovação local obrigatória
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" disabled={busy || hasActiveRequest} onClick={() => {
                  setBusy(true); setError(''); void operatorCall<SupportResult>(apiUrl, session.accessToken, 'request', { id: c.id }).then(result => { if (identity.current.apiUrl === apiUrl && identity.current.token === session.accessToken) onResult(result) }).catch(error => setError(errorMessage(error))).finally(() => setBusy(false))
                }} className="gap-1.5 bg-domus-accent font-semibold text-domus-ink hover:bg-domus-accent/90">
                  <span>Pedir autorização</span>
                  <ArrowRight className="size-3.5" />
                </Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => {
                  setBusy(true); setError(''); void operatorCall(apiUrl, session.accessToken, 'forget', { id: c.id }).then(() => setConnections(rows => rows?.filter(r => r.id !== c.id) ?? null)).catch(error => setError(errorMessage(error))).finally(() => setBusy(false))
                }} className="text-domus-muted hover:text-domus-danger gap-1">
                  <Trash2 className="size-3.5" />
                  <span className="sr-only sm:not-sr-only text-xs">Revogar vínculo</span>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>}
    {error && <Alert variant="danger" role="alert">{error}</Alert>}
  </CardContent></Card>
}
