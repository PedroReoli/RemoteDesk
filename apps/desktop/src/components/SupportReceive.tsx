import { ConfirmAction } from './ui/confirm-action'
import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Link2 } from 'lucide-react'
import { hasNativeAgent } from '../services/agentPairing'
import { prepareSupportHost, hostCall, scopeLabel, errorMessage, type HostSnapshot, type SupportCode } from '../services/support'
import { listHostRequests, type HostEntry } from '../services/hostConsent'
import { HostConsent } from './HostConsent'
import { SupportComputer } from './SupportComputer'
import { supportInviteLink } from '../services/supportInvite'
import type { UiDiagnostic } from '../types/uiEvents'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { ChoiceGroup } from './ui/choice-group'

import type { ReceivePage } from './LeftSidebar'

export function SupportReceive({ apiUrl, prepared, setPrepared, entries, onEntries, onConnect, connectionBusy, onDiagnostic, view, onNavigate }: {
  apiUrl: string; prepared: boolean; setPrepared: (ready: boolean) => void; entries: HostEntry[];
  view: ReceivePage; onNavigate: (view: ReceivePage) => void;
  onEntries: (entries: HostEntry[]) => void; onConnect: (id: string) => void;
  connectionBusy: boolean;
  onDiagnostic: UiDiagnostic;
}) {
  const [mode, setMode] = useState<'ONCE' | 'RECURRING'>('ONCE')
  const [scope, setScope] = useState<'VIEW' | 'CONTROL'>('VIEW')
  const [acknowledged, setAcknowledged] = useState(false)
  const [inviteHelpOpen, setInviteHelpOpen] = useState(false)
  const [code, setCode] = useState<SupportCode | null>(null)
  const [codeVisible, setCodeVisible] = useState(false)
  const [snapshot, setSnapshot] = useState<HostSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const hide = () => setCodeVisible(false)
    window.addEventListener('blur', hide)
    return () => window.removeEventListener('blur', hide)
  }, [])
  const [error, setError] = useState('')
  const [requestsError, setRequestsError] = useState(false)
  const [snapshotError, setSnapshotError] = useState(false)
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)
  const [clock, setClock] = useState(Date.now)
  const generation = useRef(0)
  const native = hasNativeAgent()
  useEffect(() => {
    if (!code?.expiresAt || view !== 'receive') return
    const expires = Date.parse(code.expiresAt)
    const timer = window.setInterval(() => {
      const now = Date.now()
      setClock(now)
      if (now >= expires) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [code?.expiresAt, view])
  useEffect(() => {
    generation.current++; setCode(null); setSnapshot(null); setError(''); setNotice(''); setCopied(false)
    setRequestsError(false); setSnapshotError(false)
  }, [apiUrl])
  useEffect(() => {
    if (!prepared || !native) return
    let live = true
    let requestsBusy = false
    let snapshotBusy = false
    let requestsFailed = false
    let snapshotFailed = false
    const pollRequests = async () => {
      if (requestsBusy) return
      requestsBusy = true
      try {
        const rows = await listHostRequests()
        if (live) {
          onEntries(rows)
          if (requestsFailed) onDiagnostic('support_poll', 'succeeded', { surface: 'requests' })
          requestsFailed = false
          setRequestsError(false)
        }
      } catch {
        if (live) {
          if (!requestsFailed) onDiagnostic('support_poll', 'failed', { surface: 'requests' })
          requestsFailed = true
          setRequestsError(true)
        }
      } finally { requestsBusy = false }
    }
    const pollSnapshot = async () => {
      if (snapshotBusy) return
      snapshotBusy = true
      try {
        const data = await hostCall<HostSnapshot>(apiUrl, 'snapshot')
        if (live) {
          setSnapshot(data)
          setCode(previous => {
            const current = data.codes.find(c => c.id === previous?.id)
            return current?.consumedAt || current?.revokedAt ? null : previous
          })
          if (snapshotFailed) onDiagnostic('support_poll', 'succeeded', { surface: 'history' })
          snapshotFailed = false
          setSnapshotError(false)
        }
      } catch {
        if (live) {
          if (!snapshotFailed) onDiagnostic('support_poll', 'failed', { surface: 'history' })
          snapshotFailed = true
          setSnapshotError(true)
        }
      } finally { snapshotBusy = false }
    }
    void pollSnapshot(); void pollRequests()
    const requestsTimer = window.setInterval(() => void pollRequests(), 2500)
    const snapshotTimer = window.setInterval(() => void pollSnapshot(), 7500)
    return () => { live = false; window.clearInterval(requestsTimer); window.clearInterval(snapshotTimer) }
  }, [apiUrl, prepared, native, onEntries, onDiagnostic])
  const seconds = code?.expiresAt ? Math.max(0, Math.ceil((Date.parse(code.expiresAt) - clock) / 1000)) : 0
  const progressPercent = Math.min(100, Math.max(0, (seconds / 600) * 100))
  const inviteLink = code?.code && code.mode === 'ONCE' ? supportInviteLink(apiUrl, code.code) : null
  async function create() {
    if (busy) return
    const attempt = generation.current; setBusy(true); setError(''); setNotice(''); setCode(null); setCopied(false)
    onDiagnostic('code_generate', 'started', { mode, scope })
    try {
      if (!prepared) { await prepareSupportHost(apiUrl); if (attempt !== generation.current) return; setPrepared(true) }
      const created = await hostCall<SupportCode>(apiUrl, 'create', { mode, scope, acknowledged })
      if (attempt === generation.current) { setClock(Date.now()); setCode(created); setAcknowledged(false); setInviteHelpOpen(false); onDiagnostic('code_generate', 'succeeded', { mode, scope }) }
    } catch (error) { if (attempt === generation.current) { setError(errorMessage(error)); onDiagnostic('code_generate', 'failed', { mode, scope }) } }
    finally { setBusy(false) }
  }
  async function revoke(id: string) {
    if (busy) return
    setBusy(true); setError(''); setNotice('Encerrando o canal local e revogando a autorização…')
    onDiagnostic('permission_revoke', 'started')
    try {
      await hostCall(apiUrl, 'revoke', { id }); setNotice('Autorização revogada. Novos pedidos por esse vínculo foram bloqueados.')
      onDiagnostic('permission_revoke', 'succeeded')
      setCode(current => current?.id === id ? null : current)
      const data = await hostCall<HostSnapshot>(apiUrl, 'snapshot'); setSnapshot(data)
    } catch (error) { onDiagnostic('permission_revoke', 'failed'); setError(errorMessage(error)); setNotice('Revogação remota não confirmada. Tente novamente; o fechamento local foi solicitado.') }
    finally { setBusy(false) }
  }
  function copyCode() {
    if (!code?.code) return
    void navigator.clipboard.writeText(code.code).then(() => {
      setCopied(true)
      setNotice('Código copiado com sucesso! Envie para o seu técnico de confiança.')
      window.setTimeout(() => setCopied(false), 3000)
    }).catch(() => {
      setNotice('Selecione o código abaixo e use Ctrl+C para copiar.')
    })
  }
  async function copyInviteLink() {
    if (!inviteLink) return
    try {
      await navigator.clipboard.writeText(inviteLink)
      setNotice('Link copiado. Envie pelo canal privado que usa com o técnico.')
    } catch {
      setNotice('Não foi possível copiar o link. Envie o código abaixo.')
    }
  }
  return <div key={view} className="domus-motion-enter space-y-4">
    {view === 'receive' && <Card as="section" aria-labelledby="receive-title" className="domus-connection-panel"><CardHeader className="domus-connection-intro"><CardTitle id="receive-title">{code?.code && seconds > 0 ? 'Seu convite está pronto' : 'Convide quem vai ajudar'}</CardTitle><CardDescription>Envie um código ao prestador e revise o pedido quando ele chegar.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {!native && <Alert variant="warning">Abra o aplicativo Windows. O navegador não gera uma identidade nem inicia atendimento.</Alert>}
        <div className="grid max-w-4xl gap-5 md:grid-cols-2">
          <ChoiceGroup id="support-kind" label="Tipo de convite" disabled={busy} value={mode} onChange={next => {
            setMode(next)
            setAcknowledged(false)
            setInviteHelpOpen(next === 'RECURRING')
          }} selectedDetails={mode === 'RECURRING' && (inviteHelpOpen ? (
            <section id="recurring-invite-help" className="domus-invite-popover" aria-labelledby="recurring-invite-title" onKeyDown={event => {
              if (event.key !== 'Escape') return
              event.stopPropagation()
              setInviteHelpOpen(false)
              event.currentTarget.closest('fieldset')?.querySelector<HTMLInputElement>('input:checked')?.focus()
            }}>
              <h3 id="recurring-invite-title" className="text-sm font-semibold">Atenção ao convite recorrente</h3>
              <p className="text-sm text-domus-muted">Depois da sua aprovação, o convite vincula a conta do prestador até você revogar o vínculo. Cada atendimento ainda precisa da sua aprovação.</p>
              <Label className="flex items-start gap-2"><Checkbox checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} />Entendo e vou enviar o convite apenas ao prestador escolhido.</Label>
              <Button type="button" size="sm" variant="secondary" onClick={event => {
                event.currentTarget.closest('fieldset')?.querySelector<HTMLInputElement>('input:checked')?.focus()
                setInviteHelpOpen(false)
              }}>{acknowledged ? 'Concluir' : 'Fechar aviso'}</Button>
            </section>
          ) : <Button type="button" size="sm" variant="outline" className="m-2" onClick={() => setInviteHelpOpen(true)}>
            {acknowledged ? 'Revisar aviso' : 'Revisar e aceitar aviso'}
          </Button>)} options={[
            { value: 'ONCE', label: 'Código de uso único', description: 'Vale por 10 minutos.' },
            { value: 'RECURRING', label: 'Prestador recorrente', description: 'Vincula o prestador após sua aprovação.' },
          ]} />
          <ChoiceGroup id="support-scope" label="Permissão do convite" disabled={busy} value={scope} onChange={setScope} options={[
            { value: 'VIEW', label: 'Somente visualização', description: 'Permite solicitar acesso à tela.' },
            { value: 'CONTROL', label: 'Tela, mouse e teclado', description: 'Permite solicitar controle do computador.' },
          ]} />
        </div>
        <div className="flex flex-wrap items-center gap-3"><Button id="tutorial-code" size="lg" className="min-h-12 w-full text-base sm:min-w-56 sm:w-auto" disabled={!native || busy || (mode === 'RECURRING' && !acknowledged)} onClick={() => { setCodeVisible(false); void create() }}>{busy ? 'Preparando…' : 'Gerar código de acesso'}</Button></div>
        {code?.code && seconds > 0 && <div className="domus-motion-enter space-y-3.5 rounded-xl border border-domus-accent/40 bg-domus-surface p-4">
          <div className="flex flex-wrap items-center gap-4">
            <SupportComputer label="Este computador" />
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-semibold text-domus-ink">Convite pronto para enviar</h3>
              <p className="mt-1 text-sm text-domus-muted">Envie o link ou o código ao prestador. O pedido aparecerá em Pedidos recebidos para você revisar.</p>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant={seconds < 60 ? 'danger' : 'info'} className="tabular-nums">
                {seconds < 60 ? `Expirando em ${seconds}s` : `Válido por ${Math.floor(seconds / 60)} min ${seconds % 60} s`}
              </Badge>
              <span className="text-xs font-medium text-domus-muted">{scopeLabel(code.scope)} · {code.mode === 'ONCE' ? 'Uso único' : 'Recorrente'}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-domus-border/40">
              <div className={`h-full transition-all duration-1000 ease-linear ${seconds < 60 ? 'bg-domus-danger' : 'bg-domus-accent'}`} style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Label className="min-w-0 flex-1" htmlFor="generated-support-code">Código para enviar ao prestador
              <Input id="generated-support-code" readOnly value={codeVisible ? code.code : '•••• •••• ••••'} onFocus={e => { if (codeVisible) e.currentTarget.select() }} className="font-mono text-sm tracking-wider" />
            </Label>
            <Button type="button" variant="outline" aria-controls="generated-support-code" aria-pressed={codeVisible} onClick={() => setCodeVisible(value => !value)}>
              {codeVisible ? 'Ocultar código' : 'Mostrar código'}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {inviteLink && <Button type="button" size="sm" onClick={() => void copyInviteLink()} className="gap-2">
              <Link2 aria-hidden="true" className="size-3.5" /> Copiar link de convite
            </Button>}
            <Button size="sm" onClick={copyCode} className="gap-2">
              {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
              {copied ? 'Código copiado!' : 'Copiar código'}
            </Button>
            <ConfirmAction variant="danger" size="sm" disabled={busy} heading="Cancelar código de suporte?" consequence="O código e o link de convite serão invalidados. Pedidos ativos desse convite também serão bloqueados." onConfirm={() => void revoke(code.id)}>Cancelar código</ConfirmAction>
          </div>
          <div className="domus-motion-enter flex items-center gap-2.5 rounded-lg border border-domus-border bg-domus-surface/60 p-2.5 text-xs text-domus-muted">
            <span className="relative flex size-2">
              <span className="relative inline-flex size-2 rounded-full bg-domus-accent" />
            </span>
            <span><strong>Aguardando o pedido de suporte.</strong> Quando ele chegar, revise a identidade do prestador e decida no Windows.</span>
          </div>
        </div>}
        <div role="status" className="empty:absolute">
          {code && seconds === 0 && <Alert>Código expirado. Gere outro para receber suporte.</Alert>}
          {notice && <p className="text-xs text-domus-accent font-medium">{notice}</p>}
        </div>
        {error && <Alert role="alert" variant="danger">{error}</Alert>}
      </CardContent></Card>}
    {view !== 'receive' && !prepared && <Card><CardHeader>
      <CardTitle>{view === 'requests' ? 'Nenhum pedido recebido' : 'Nenhum convite criado'}</CardTitle>
      <CardDescription>{view === 'requests' ? 'Os pedidos de quem recebeu seu convite aparecem aqui.' : 'Gere um convite para a pessoa que vai prestar suporte a este computador.'}</CardDescription>
      {view === 'requests' && <div className="pt-4"><SupportComputer label="Este computador" /></div>}
    </CardHeader><CardContent><Button type="button" onClick={() => onNavigate('receive')}>Criar novo convite</Button></CardContent></Card>}
    {prepared && view === 'requests' && <>
      {entries.filter(e => e.localStatus === 'APPROVED_TRANSPORT_BLOCKED' && Date.parse(e.request.expiresAt) > clock).map(e => (
        <Alert key={e.request.id} variant="success" className="domus-motion-enter flex flex-wrap items-center justify-between gap-3">
          <span>Pedido aprovado. Conecte para conferir a identidade do prestador. O monitor será autorizado em uma etapa separada no Windows.</span>
          <Button size="sm" disabled={!native || busy || connectionBusy} onClick={() => onConnect(e.request.id)}>Conectar atendimento aprovado</Button>
        </Alert>
      ))}
      {requestsError && <Alert role="status" variant="warning">Pedidos indisponíveis. O aplicativo tenta novamente automaticamente.</Alert>}
      <HostConsent entries={entries} onUpdate={onEntries} />
    </>}
    {prepared && view === 'invitations' && <>
      <div className="flex justify-end"><Button type="button" onClick={() => onNavigate('receive')}>Criar novo convite</Button></div>
      {snapshotError && <Alert role="status" variant="warning">Histórico de convites indisponível.</Alert>}
      {!snapshotError && !snapshot?.codes.length && <p className="text-sm text-domus-muted">{snapshot ? 'Nenhum convite registrado.' : 'Consultando seus convites…'}</p>}
      {!!snapshot?.codes.length && <Card><CardHeader><CardTitle>Convites e prestadores autorizados</CardTitle><CardDescription>Revogar também bloqueia os pedidos ainda ativos desse vínculo.</CardDescription></CardHeader><CardContent><ul className="divide-y divide-domus-border">{snapshot.codes.map(c => <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5"><div><p className="text-sm font-medium">{c.operatorName || 'Convite ainda sem prestador'}</p><p className="text-xs text-domus-muted">{scopeLabel(c.scope)} · {c.mode === 'RECURRING' ? 'Recorrente' : 'Uso único'} · {c.revokedAt ? 'Revogado' : c.expiresAt && Date.parse(c.expiresAt) <= clock ? 'Expirado' : c.consumedAt ? 'Vinculado' : 'Aguardando uso'}</p></div><ConfirmAction heading="Revogar autorização?" consequence="O convite e o vínculo deixam de permitir novos pedidos. O aplicativo solicitará o bloqueio dos pedidos ativos associados." variant="danger" size="sm" disabled={busy || !!c.revokedAt || !!(c.expiresAt && Date.parse(c.expiresAt) <= clock)} onConfirm={() => void revoke(c.id)}>Revogar autorização</ConfirmAction></li>)}</ul></CardContent></Card>}
    </>}
  </div>
}
