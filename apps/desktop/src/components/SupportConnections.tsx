import { useEffect, useRef, useState } from 'react'
import { operatorCall, scopeLabel, errorMessage, type OperatorSession, type SupportResult, type TrustedConnection } from '../services/support'
import { Alert } from './ui/alert'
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
  return <Card><CardHeader><CardTitle>Computadores autorizados</CardTitle><CardDescription>Vínculos recorrentes aprovados pela pessoa atendida. Cada novo atendimento exige outra aprovação local.</CardDescription></CardHeader><CardContent className="space-y-4">
    {!session ? <p>Entre em Prestar suporte para consultar suas autorizações.</p> : <><Button variant="secondary" disabled={busy} onClick={() => void refresh()}>{busy ? 'Consultando…' : 'Atualizar autorizações'}</Button>{connections === null && <p className="text-sm text-domus-muted">Atualize para consultar as autorizações da sua conta.</p>}{connections?.length === 0 && <p>Nenhum vínculo recorrente. Peça um convite recorrente à pessoa atendida.</p>}<ul className="divide-y divide-domus-border">{connections?.map(c => <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div><p className="font-semibold">{c.hostname}</p><p className="text-sm text-domus-muted">{scopeLabel(c.scope)} · Aprovação local obrigatória</p></div><div className="flex flex-wrap gap-3"><Button disabled={busy || hasActiveRequest} onClick={() => {
      setBusy(true); setError(''); void operatorCall<SupportResult>(apiUrl, session.accessToken, 'request', { id: c.id }).then(result => { if (identity.current.apiUrl === apiUrl && identity.current.token === session.accessToken) onResult(result) }).catch(error => setError(errorMessage(error))).finally(() => setBusy(false))
    }}>Pedir autorização</Button><Button variant="danger" disabled={busy} onClick={() => {
      setBusy(true); setError(''); void operatorCall(apiUrl, session.accessToken, 'forget', { id: c.id }).then(() => setConnections(rows => rows?.filter(r => r.id !== c.id) ?? null)).catch(error => setError(errorMessage(error))).finally(() => setBusy(false))
    }}>Revogar vínculo</Button></div></li>)}</ul></>}{error && <Alert variant="danger" role="alert">{error}</Alert>}
  </CardContent></Card>
}
