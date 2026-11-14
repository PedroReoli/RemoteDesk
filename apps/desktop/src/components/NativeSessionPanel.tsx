import { useEffect, useRef, useState } from 'react'
import { RemoteCanvasViewer } from './RemoteCanvasViewer'
import { listMonitors, type DisplayInfo, type FramePayload } from '../services/tauriIpc'
import { startNativeSession, openSessionView, closeNativeSession, sendSessionInput, releaseSessionInput, onSessionFrame, onSessionEnded, type SessionInput } from '../services/nativeSession'
import type { RelayStatus } from '../services/relay'
import { Alert } from './ui/alert'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Label } from './ui/label'
import { Select } from './ui/select'

export function NativeSessionPanel({ status, onUpdate }: { status: RelayStatus; onUpdate: (s: RelayStatus) => void }) {
  const [monitors, setMonitors] = useState<DisplayInfo[]>([])
  const [display, setDisplay] = useState<number | null>(null)
  const [frame, setFrame] = useState<FramePayload | null>(null)
  const [control, setControl] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ended, setEnded] = useState(false)
  const generation = status.generation
  const view = status.viewOpen === true && status.live === true && !ended
  const current = useRef({ view, control, generation, requestId: status.requestId })
  current.current = { view, control, generation, requestId: status.requestId }
  const moveTime = useRef(0)
  const pendingClose = useRef<{ requestId: string; generation: number } | null>(null)
  useEffect(() => {
    if (status.role !== 'operator' || generation === undefined) return
    if (pendingClose.current?.requestId === status.requestId && pendingClose.current.generation === generation) {
      pendingClose.current = null
    }
    let mounted = true
    const cleanup: (() => void)[] = []
    setFrame(null); setEnded(false); setControl(false)
    async function subscribe() {
      const frameOff = await onSessionFrame(e => {
        const c = current.current
        if (mounted && c.view && e.requestId === c.requestId && e.generation === c.generation) setFrame(e.frame)
      })
      if (!mounted) { frameOff(); return }; cleanup.push(frameOff)
      const endedOff = await onSessionEnded(e => {
        if (mounted && e.requestId === status.requestId && e.generation === generation) { current.current.view = false; setFrame(null); setControl(false); setEnded(true) }
      })
      if (!mounted) { endedOff(); return }; cleanup.push(endedOff)
    }
    void subscribe().catch(() => { if (mounted) { setError('Eventos de sessão indisponíveis; canal encerrado.'); void closeNativeSession(status.requestId, generation) } })
    return () => {
      mounted = false; cleanup.forEach(off => off())
      const closing = { requestId: status.requestId, generation }
      pendingClose.current = closing
      // StrictMode reinstalls the same subscription synchronously in development.
      queueMicrotask(() => {
        if (pendingClose.current !== closing) return
        pendingClose.current = null
        void closeNativeSession(closing.requestId, closing.generation).catch(() => {})
      })
    }
  }, [status.requestId, generation, status.role])
  useEffect(() => { if (!view) { setFrame(null); setControl(false) } }, [view])
  function fail(e: unknown) { setError(typeof e === 'string' ? e : e instanceof Error ? e.message : 'Operação não confirmada.'); setControl(false) }
  async function run(action: () => Promise<RelayStatus>) { setBusy(true); setError(''); try { onUpdate(await action()) } catch (e) { fail(e) } finally { setBusy(false) } }
  function release() {
    setControl(false)
    if (generation !== undefined && status.scope === 'CONTROL') void releaseSessionInput(status.requestId, generation).catch(() => { void closeNativeSession(status.requestId, generation).catch(() => {}) })
  }
  function input(event: SessionInput) {
    if (!current.current.view || !current.current.control || status.scope !== 'CONTROL' || generation === undefined) return
    if (event.device === 'mouse' && event.kind === 'move') {
      if (performance.now() - moveTime.current < 150) return
      moveTime.current = performance.now()
    }
    void sendSessionInput(status.requestId, generation, event).catch(e => { fail(e); void closeNativeSession(status.requestId, generation).catch(() => {}) })
  }
  if (generation === undefined) return null
  return <section aria-labelledby="native-session-title" className="space-y-3 rounded-xl border border-domus-border p-4">
    <h3 id="native-session-title" className="text-lg font-bold">Tela e entrada experimental</h3>
    <p>Uma falha encerra o acesso; não há retomada automática. O monitor só é autorizado no diálogo Windows depois da identidade e das chaves confirmadas.</p>
    {status.role === 'agent' ? <>
      <Button variant="secondary" disabled={!status.live || !status.cipherReady || status.nativeActive || busy} onClick={() => {
        setBusy(true); setError(''); void listMonitors().then(values => { setMonitors(values); setDisplay(values[0]?.id ?? null) }).catch(fail).finally(() => setBusy(false))
      }}>Listar monitores locais</Button>
      <Label htmlFor="session-monitor">Monitor a compartilhar<Select id="session-monitor" value={display ?? ''} disabled={busy || status.nativeActive} onChange={e => setDisplay(Number(e.target.value))}>
        <option value="" disabled>Selecione um monitor</option>{monitors.map(m => <option key={m.id} value={m.id}>{m.name} · {m.width}×{m.height} · ID {m.id}</option>)}
      </Select></Label>
      <Button disabled={!status.live || !status.cipherReady || display === null || status.nativeActive || busy} onClick={() => void run(() => startNativeSession(status.requestId, generation, display!))}>Autorizar no Windows e iniciar compartilhamento</Button>
      {status.nativeActive && <p role="status">Monitor autorizado em compartilhamento · {status.scope === 'CONTROL' ? 'Controle remoto permitido' : 'Somente visualização'}</p>}
    </> : <>
      <Button disabled={!status.live || !status.cipherReady || status.remoteDisplay === null || status.remoteDisplay === undefined || busy || view} onClick={() => void run(() => openSessionView(status.requestId, generation))}>Abrir tela autorizada pelo host</Button>
      <Label className="flex items-center gap-2"><Checkbox checked={control} disabled={!view || status.scope !== 'CONTROL'} onChange={e => { if (e.target.checked) setControl(true); else release() }} />Enviar entrada à máquina remota</Label>
      <p>Tab mantém a navegação local. Sair do canvas libera a entrada; feche o canal para encerrar a sessão.</p>
      <div className="aspect-video min-h-48"><RemoteCanvasViewer currentFrame={frame} status={view ? 'connected' : 'ended'} enableIpcDispatch={false} onSessionInput={control ? input : undefined} onSessionBlur={release} /></div>
    </>}
    <Button variant="danger" onClick={() => { setControl(false); setFrame(null); void closeNativeSession(status.requestId, generation).catch(fail) }}>Encerrar esta sessão agora</Button>
    {error && <Alert role="alert" variant="danger">{error}</Alert>}
    {status.nativeError && <Alert role="alert" variant="danger">IO encerrado: {status.nativeError}</Alert>}
  </section>
}
