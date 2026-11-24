import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Share2 } from 'lucide-react'
import { hasNativeAgent } from '../services/agentPairing'
import { prepareSupportHost, hostCall, scopeLabel, errorMessage, type HostSnapshot, type SupportCode } from '../services/support'
import { listHostRequests, type HostEntry } from '../services/hostConsent'
import { HostConsent } from './HostConsent'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Select } from './ui/select'

export function SupportReceive({ apiUrl, prepared, setPrepared, entries, onEntries, onSnapshot, onConnect }: {
  apiUrl: string; prepared: boolean; setPrepared: (ready: boolean) => void; entries: HostEntry[];
  onEntries: (entries: HostEntry[]) => void; onSnapshot: (snapshot: HostSnapshot) => void; onConnect: (id: string) => void;
}) {
  const [mode, setMode] = useState<'ONCE' | 'RECURRING'>('ONCE')
  const [scope, setScope] = useState<'VIEW' | 'CONTROL'>('VIEW')
  const [acknowledged, setAcknowledged] = useState(false)
  const [code, setCode] = useState<SupportCode | null>(null)
  const [snapshot, setSnapshot] = useState<HostSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)
  const [clock, setClock] = useState(Date.now)
  const callbacks = useRef({ onEntries, onSnapshot }); callbacks.current = { onEntries, onSnapshot }
  const generation = useRef(0)
  const native = hasNativeAgent()
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 1000); return () => window.clearInterval(timer) }, [])
  useEffect(() => {
    generation.current++; setCode(null); setSnapshot(null); setError(''); setNotice(''); setCopied(false)
  }, [apiUrl])
  useEffect(() => {
    if (!prepared || !native) return
    let live = true; let pending = false
    const poll = async () => {
      if (pending) return; pending = true
      try {
        const data = await hostCall<HostSnapshot>(apiUrl, 'snapshot')
        const rows = await listHostRequests()
        if (live) {
          setSnapshot(data); callbacks.current.onSnapshot(data); callbacks.current.onEntries(rows)
          setCode(previous => {
            const current = data.codes.find(c => c.id === previous?.id)
            return current?.consumedAt || current?.revokedAt ? null : previous
          })
          setError('')
        }
      } catch (error) { if (live) setError(errorMessage(error)) }
      finally { pending = false }
    }
    void poll(); const timer = window.setInterval(() => void poll(), 5000)
    return () => { live = false; window.clearInterval(timer) }
  }, [apiUrl, prepared, native])
  const autoConnectRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    for (const entry of entries) {
      if (entry.localStatus === 'APPROVED_TRANSPORT_BLOCKED' && Date.parse(entry.request.expiresAt) > clock) {
        if (!autoConnectRef.current.has(entry.request.id)) {
          autoConnectRef.current.add(entry.request.id)
          onConnect(entry.request.id)
        }
      }
    }
  }, [entries, clock, onConnect])
  const seconds = code?.expiresAt ? Math.max(0, Math.ceil((Date.parse(code.expiresAt) - clock) / 1000)) : 0
  const progressPercent = Math.min(100, Math.max(0, (seconds / 600) * 100))
  async function create() {
    if (busy) return
    const attempt = generation.current; setBusy(true); setError(''); setNotice(''); setCode(null); setCopied(false)
    try {
      if (!prepared) { await prepareSupportHost(apiUrl); if (attempt !== generation.current) return; setPrepared(true) }
      const created = await hostCall<SupportCode>(apiUrl, 'create', { mode, scope, acknowledged })
      if (attempt === generation.current) { setCode(created); setAcknowledged(false) }
    } catch (error) { if (attempt === generation.current) setError(errorMessage(error)) }
    finally { setBusy(false) }
  }
  async function revoke(id: string) {
    if (busy) return
    setBusy(true); setError(''); setNotice('Encerrando o canal local e revogando a autorização…')
    try {
      await hostCall(apiUrl, 'revoke', { id }); setNotice('Autorização revogada. Novos pedidos por esse vínculo foram bloqueados.')
      setCode(current => current?.id === id ? null : current)
      const data = await hostCall<HostSnapshot>(apiUrl, 'snapshot'); setSnapshot(data); onSnapshot(data)
    } catch (error) { setError(errorMessage(error)); setNotice('Revogação remota não confirmada. Tente novamente; o fechamento local foi solicitado.') }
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
  function shareWhatsApp() {
    if (!code?.code) return
    const text = `Olá! Para acessar meu computador pelo Domus RemoteDesk, use meu código de conexão temporário: ${code.code} (válido por 10 minutos).`
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank')
  }
  return <div className="space-y-4">
    <Card as="section" aria-labelledby="receive-title"><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle id="receive-title">Receber suporte neste computador</CardTitle><Badge variant={prepared ? 'success' : 'neutral'}>{prepared ? 'Pronto para receber' : 'Sem conta necessária'}</Badge></div><CardDescription>Gere um convite temporário, envie ao técnico de confiança e aprove o pedido na janela do Windows.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {!native && <Alert variant="warning">Abra o aplicativo Windows. O navegador não gera uma identidade nem inicia atendimento.</Alert>}
        <ol id="tutorial-code" className="domus-scroll grid gap-2 text-xs text-domus-muted sm:grid-cols-3"><li className="rounded-lg border border-domus-border bg-domus-paper/60 px-3 py-2"><strong className="text-domus-ink">1. Gerar convite</strong> · Crie e copie o código seguro.</li><li className="rounded-lg border border-domus-border bg-domus-paper/60 px-3 py-2"><strong className="text-domus-ink">2. Aprovar técnico</strong> · Confira o nome no diálogo Windows.</li><li className="rounded-lg border border-domus-border bg-domus-paper/60 px-3 py-2"><strong className="text-domus-ink">3. Autorizar tela</strong> · Confirme o monitor e encerre quando quiser.</li></ol>
        <div id="tutorial-decision" className="grid gap-3 md:grid-cols-2"><Label htmlFor="support-kind">Tipo de convite<Select id="support-kind" disabled={busy} value={mode} onChange={e => { setMode(e.target.value as typeof mode); setAcknowledged(false) }}><option value="ONCE">Código de uso único</option><option value="RECURRING">Autorizar um prestador recorrente</option></Select></Label>
          <Label htmlFor="support-scope">O que poderá ser solicitado<Select id="support-scope" disabled={busy} value={scope} onChange={e => setScope(e.target.value as typeof scope)}><option value="VIEW">Somente visualização</option><option value="CONTROL">Tela, mouse e teclado</option></Select></Label></div>
        {mode === 'RECURRING' && <Alert variant="warning"><p className="mb-2.5">O primeiro prestador que usar este convite ficará vinculado à própria conta após sua aprovação. A autorização não tem prazo final e poderá ser revogada abaixo. Cada atendimento continuará exigindo sua aprovação. Não há acesso desassistido.</p><Label className="flex items-start gap-2"><Checkbox checked={acknowledged} onChange={e => setAcknowledged(e.target.checked)} disabled={busy} />Entendo o vínculo recorrente e vou enviar o convite somente ao prestador desejado.</Label></Alert>}
        <div className="flex flex-wrap items-center gap-3"><Button disabled={!native || busy || (mode === 'RECURRING' && !acknowledged)} onClick={() => void create()}>{busy ? 'Preparando…' : 'Gerar código de acesso'}</Button></div>
        {code?.code && seconds > 0 && <div className="space-y-3.5 rounded-lg border border-domus-accent/40 bg-domus-paper/90 p-4" role="status">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant={seconds < 60 ? 'danger' : 'info'} className="tabular-nums">
                {seconds < 60 ? `Expirando em ${seconds}s` : `Válido por ${Math.floor(seconds / 60)} min ${seconds % 60} s`}
              </Badge>
              <span className="text-xs font-medium text-domus-muted">{scopeLabel(code.scope)} · Uso único</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-domus-border/40">
              <div className={`h-full transition-all duration-1000 ease-linear ${seconds < 60 ? 'bg-domus-danger' : 'bg-domus-accent'}`} style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
          <Label htmlFor="generated-support-code">Código para enviar ao prestador<Input id="generated-support-code" readOnly value={code.code} onFocus={e => e.currentTarget.select()} className="font-mono text-xs tracking-wider" /></Label>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="default" size="sm" onClick={copyCode} className="gap-2">
              {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
              {copied ? 'Código copiado!' : 'Copiar código'}
            </Button>
            <Button type="button" variant="secondary" size="sm" onClick={shareWhatsApp} className="gap-2 border-emerald-600/30 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400">
              <Share2 className="size-3.5" />
              Compartilhar no WhatsApp
            </Button>
            <Button variant="danger" size="sm" disabled={busy} onClick={() => void revoke(code.id)}>Cancelar código</Button>
          </div>
          <div className="flex items-center gap-2.5 rounded-lg border border-domus-border bg-domus-surface/60 p-2.5 text-xs text-domus-muted">
            <span className="relative flex size-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-domus-accent opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-domus-accent" />
            </span>
            <span><strong>Aguardando seu técnico solicitar acesso.</strong> Mantenha esta tela aberta; uma janela oficial do Windows surgirá para confirmação do monitor.</span>
          </div>
        </div>}
        {code && seconds === 0 && <Alert>Código expirado. Gere outro para receber suporte.</Alert>}
        {notice && <p role="status" className="text-xs text-domus-accent font-medium">{notice}</p>}{error && <Alert role="alert" variant="danger">{error}</Alert>}
      </CardContent></Card>
    {prepared && <>
      {entries.filter(e => e.localStatus === 'APPROVED_TRANSPORT_BLOCKED' && Date.parse(e.request.expiresAt) > clock).map(e => <Alert key={e.request.id} variant="success" className="flex flex-wrap items-center justify-between gap-3"><span>Pedido aprovado. Conecte e confirme a identidade do prestador; depois autorize o monitor.</span><Button size="sm" disabled={busy} onClick={() => onConnect(e.request.id)}>Conectar atendimento aprovado</Button></Alert>)}
      <HostConsent entries={entries} onUpdate={onEntries} />
      {!!snapshot?.codes.length && <Card><CardHeader><CardTitle>Convites e prestadores autorizados</CardTitle><CardDescription>Revogar também bloqueia os pedidos ainda ativos desse vínculo.</CardDescription></CardHeader><CardContent><ul className="divide-y divide-domus-border">{snapshot.codes.map(c => <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5"><div><p className="text-sm font-medium">{c.operatorName || 'Convite ainda sem prestador'}</p><p className="text-xs text-domus-muted">{scopeLabel(c.scope)} · {c.mode === 'RECURRING' ? 'Recorrente' : 'Uso único'} · {c.revokedAt ? 'Revogado' : c.expiresAt && Date.parse(c.expiresAt) <= clock ? 'Expirado' : c.consumedAt ? 'Vinculado' : 'Aguardando uso'}</p></div><Button variant="danger" size="sm" disabled={busy || !!c.revokedAt || !!(c.expiresAt && Date.parse(c.expiresAt) <= clock)} onClick={() => void revoke(c.id)}>Revogar autorização</Button></li>)}</ul></CardContent></Card>}
    </>}
  </div>
}
