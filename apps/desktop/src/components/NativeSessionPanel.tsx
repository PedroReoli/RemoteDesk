import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, Keyboard, Monitor, Power, Scaling, ShieldCheck } from 'lucide-react'
import { RemoteCanvasViewer } from './RemoteCanvasViewer'
import { SupportFailure } from './SupportFailure'
import { listMonitors, type DisplayInfo, type FramePayload } from '../services/tauriIpc'
import { startNativeSession, openSessionView, closeNativeSession, sendSessionInput, releaseSessionInput, pauseNativeControl, onSessionFrame, onSessionEnded, type SessionInput } from '../services/nativeSession'
import type { UiAction, UiOutcome } from '../types/uiEvents'
import type { RelayStatus } from '../services/relay'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Label } from './ui/label'
import { Select } from './ui/select'

export function NativeSessionPanel({ status, onUpdate, onDiagnostic, onCopyDiagnostics, peerName, onStop }: {
  status: RelayStatus; onUpdate: (s: RelayStatus) => void; onDiagnostic?: (action: UiAction, outcome: UiOutcome) => void;
  onCopyDiagnostics?: (requestId?: string) => void;
  peerName?: string;
  onStop?: () => void;
}) {
  const [monitors, setMonitors] = useState<DisplayInfo[]>([])
  const [display, setDisplay] = useState<number | null>(null)
  const [frame, setFrame] = useState<FramePayload | null>(null)
  const [control, setControl] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [scaleMode, setScaleMode] = useState<'fit' | 'original'>('fit')
  const [showKeys, setShowKeys] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ended, setEnded] = useState(false)
  const generation = status.generation
  const secondsLeft = status.remainingMs === undefined ? null : Math.ceil(status.remainingMs / 1000)
  const deadlineLabel = secondsLeft === null ? null : `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`
  const view = status.viewOpen === true && status.live === true && !ended
  const mayControl = view && control && status.scope === 'CONTROL' && !status.controlPaused
  const current = useRef({ view, control: mayControl, generation, requestId: status.requestId })
  current.current = { view, control: mayControl, generation, requestId: status.requestId }
  const moveTime = useRef(0)
  const pendingClose = useRef<{ requestId: string; generation: number } | null>(null)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && expanded) setExpanded(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [expanded])

  async function sendSpecialKey(combo: 'ctrl_alt_del' | 'win_l' | 'alt_tab' | 'esc') {
    if (!current.current.view || !current.current.control || status.scope !== 'CONTROL' || generation === undefined) return
    setShowKeys(false)
    try {
      if (combo === 'ctrl_alt_del') {
        await sendSessionInput(status.requestId, generation, { device: 'keyboard', kind: 'down', key: 'Delete', code: 'Delete', ctrl: true, alt: true, shift: false, meta: false })
        await sendSessionInput(status.requestId, generation, { device: 'keyboard', kind: 'up', key: 'Delete', code: 'Delete', ctrl: true, alt: true, shift: false, meta: false })
      } else if (combo === 'win_l') {
        await sendSessionInput(status.requestId, generation, { device: 'keyboard', kind: 'down', key: 'l', code: 'KeyL', ctrl: false, alt: false, shift: false, meta: true })
        await sendSessionInput(status.requestId, generation, { device: 'keyboard', kind: 'up', key: 'l', code: 'KeyL', ctrl: false, alt: false, shift: false, meta: true })
      } else if (combo === 'alt_tab') {
        await sendSessionInput(status.requestId, generation, { device: 'keyboard', kind: 'down', key: 'Tab', code: 'Tab', ctrl: false, alt: true, shift: false, meta: false })
        await sendSessionInput(status.requestId, generation, { device: 'keyboard', kind: 'up', key: 'Tab', code: 'Tab', ctrl: false, alt: true, shift: false, meta: false })
      } else if (combo === 'esc') {
        await sendSessionInput(status.requestId, generation, { device: 'keyboard', kind: 'down', key: 'Escape', code: 'Escape', ctrl: false, alt: false, shift: false, meta: false })
        await sendSessionInput(status.requestId, generation, { device: 'keyboard', kind: 'up', key: 'Escape', code: 'Escape', ctrl: false, alt: false, shift: false, meta: false })
      }
    } catch (e) {
      fail(e)
    }
  }
  const fail = useCallback((e: unknown) => {
    setError(typeof e === 'string' ? e : e instanceof Error ? e.message : 'Operação não confirmada.')
    setControl(false)
  }, [])
  const run = useCallback(async (action: () => Promise<RelayStatus>) => {
    setBusy(true)
    setError('')
    try {
      const res = await action()
      if (res && typeof res === 'object' && res.state) onUpdate(res)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }, [fail, onUpdate])
  useEffect(() => {
    if (status.role !== 'agent' || !status.live || !status.cipherReady || status.nativeActive) return
    let active = true
    void listMonitors().then(values => {
      if (active && Array.isArray(values)) {
        setMonitors(values)
        setDisplay(prev => prev ?? values[0]?.id ?? null)
      }
    }).catch(() => {})
    return () => { active = false }
  }, [status.role, status.live, status.cipherReady, status.nativeActive])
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
  useEffect(() => { if (!view) { setFrame(null); setControl(false); setExpanded(false) } }, [view])
  function release() {
    setControl(false)
    if (generation !== undefined && status.scope === 'CONTROL') void releaseSessionInput(status.requestId, generation).catch(() => { void closeNativeSession(status.requestId, generation).catch(() => {}) })
  }
  function input(event: SessionInput) {
    if (!current.current.view || !current.current.control || status.scope !== 'CONTROL' || generation === undefined) return
    if (event.device === 'mouse' && event.kind === 'move') {
      if (performance.now() - moveTime.current < 25) return
      moveTime.current = performance.now()
    }
    void sendSessionInput(status.requestId, generation, event).catch(e => { fail(e); void closeNativeSession(status.requestId, generation).catch(() => {}) })
  }
  if (generation === undefined) return null
  return <section aria-labelledby="native-session-title" className={expanded && view ? 'fixed inset-0 z-50 flex flex-col gap-2 bg-domus-bg p-3 shadow-2xl' : 'space-y-3'}>
    <div className="domus-session-bar flex flex-wrap items-center justify-between gap-3 rounded-lg border border-domus-border p-3">
      <div>
        <h3 id="native-session-title" className="text-sm font-semibold">{peerName || (status.role === 'agent' ? 'Compartilhar tela' : 'Tela remota')}</h3>
        <span className="text-xs text-domus-muted">{status.role === 'agent'
          ? status.nativeActive ? (status.scope === 'CONTROL' && !status.controlPaused ? 'Controle permitido' : 'Somente visualização') : 'Escolha o monitor e confirme no Windows.'
          : view ? (mayControl ? 'Controle ativo' : 'Somente visualização') : 'Aguardando a tela autorizada pela pessoa atendida.'}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {status.role === 'operator' && status.remoteDisplay != null && <span className="inline-flex items-center gap-1.5 rounded-md border border-domus-border px-2 py-1 text-xs">
          <Monitor className="size-3.5" aria-hidden="true" /> Monitor autorizado
        </span>}
        {status.live && deadlineLabel !== null && <span className="tabular-nums text-xs text-domus-muted">Prazo local {deadlineLabel}</span>}
        {status.role === 'operator' && view && (
          <Button size="sm" variant="secondary" aria-pressed={expanded} onClick={() => setExpanded(v => !v)}>
            {expanded ? 'Recolher visualização' : 'Expandir visualização'}
          </Button>
        )}
        <Button id="session-stop" size="sm" variant="danger" onClick={() => {
          current.current.control = false
          setControl(false)
          setFrame(null)
          setExpanded(false)
          if (onStop) onStop()
          else void closeNativeSession(status.requestId, generation).catch(fail)
        }} className="gap-1.5 text-xs">
          <Power className="size-3.5" aria-hidden="true" />
          Encerrar sessão
        </Button>
      </div>
    </div>
    {status.role === 'agent' ? <>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <Label htmlFor="session-monitor">Monitor a compartilhar<Select id="session-monitor" value={display ?? ''} disabled={busy || status.nativeActive} onChange={e => setDisplay(Number(e.target.value))}>
          <option value="" disabled>Selecione um monitor</option>{monitors.map((m, index) => <option key={m.id} value={m.id}>Monitor {index + 1} — {m.name} ({m.width} × {m.height})</option>)}
        </Select></Label>
        <Button variant="secondary" disabled={!status.live || !status.cipherReady || status.nativeActive || busy} onClick={() => {
          setBusy(true); setError(''); void listMonitors().then(values => { setMonitors(values); setDisplay(values[0]?.id ?? null) }).catch(fail).finally(() => setBusy(false))
        }}>Listar monitores locais</Button>
      </div>
      <Button disabled={!status.live || !status.cipherReady || display === null || status.nativeActive || busy} onClick={() => void run(() => startNativeSession(status.requestId, generation, display!))}>Autorizar no Windows e iniciar compartilhamento</Button>
      {status.nativeActive && status.scope === 'CONTROL' && <Button type="button" variant="outline" disabled={busy || status.controlPaused} onClick={() => void run(async () => {
        onDiagnostic?.('control_pause', 'started')
        try {
          const next = await pauseNativeControl(status.requestId, generation)
          onDiagnostic?.('control_pause', 'succeeded')
          return next
        } catch (error) {
          onDiagnostic?.('control_pause', 'failed')
          throw error
        }
      })}>Pausar controle</Button>}
      {status.nativeActive && <p role="status" className="text-xs font-medium text-domus-success">{status.controlPaused
        ? status.controlPauseConfirmed ? 'Controle pausado. A tela continua visível. Para voltar a controlar, inicie um novo atendimento.' : 'Bloqueio solicitado. Aguardando liberação de mouse e teclado.'
        : status.scope === 'CONTROL' ? 'Monitor em compartilhamento. Controle remoto permitido.' : 'Monitor em compartilhamento. Somente visualização.'}</p>}
    </> : <>
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-domus-border bg-domus-surface px-3 py-2">
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" disabled={!status.live || !status.cipherReady || status.remoteDisplay === null || status.remoteDisplay === undefined || busy || view || ended} onClick={() => void run(() => openSessionView(status.requestId, generation))}>Abrir tela autorizada pelo host</Button>
          <Label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
            <Checkbox checked={mayControl} disabled={!view || status.scope !== 'CONTROL' || status.controlPaused} onChange={e => { if (e.target.checked) setControl(true); else release() }} />
            <span className={mayControl ? 'text-domus-accent font-semibold' : 'text-domus-ink'}>
              {status.controlPaused ? 'Controle pausado pela pessoa atendida' : mayControl ? 'Controle ativo (mouse e teclado)' : 'Enviar entrada à máquina remota'}
            </span>
          </Label>
          {view && mayControl && (
            <div className="relative">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setShowKeys(s => !s)}
                className="gap-1 text-xs"
                title="Enviar atalhos de sistema ao computador remoto"
              >
                <Keyboard className="size-3.5" />
                <span>Atalhos</span>
                <ChevronDown className="size-3 text-domus-muted" />
              </Button>
              {showKeys && (
                <div
                  role="menu"
                  aria-label="Atalhos remotos"
                  className="absolute left-0 top-full z-50 mt-1 flex min-w-44 flex-col rounded-lg border border-domus-border bg-domus-surface p-1 shadow-2xl backdrop-blur-md"
                >
                  <button
                    type="button"
                    onClick={() => void sendSpecialKey('ctrl_alt_del')}
                    className="flex items-center justify-between rounded px-2.5 py-1.5 text-left text-xs font-medium text-domus-ink hover:bg-domus-paper hover:text-domus-accent transition-colors"
                  >
                    <span>Ctrl + Alt + Del</span>
                    <span className="text-[10px] text-domus-muted">Segurança</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendSpecialKey('win_l')}
                    className="flex items-center justify-between rounded px-2.5 py-1.5 text-left text-xs font-medium text-domus-ink hover:bg-domus-paper hover:text-domus-accent transition-colors"
                  >
                    <span>Win + L</span>
                    <span className="text-[10px] text-domus-muted">Bloquear</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendSpecialKey('alt_tab')}
                    className="flex items-center justify-between rounded px-2.5 py-1.5 text-left text-xs font-medium text-domus-ink hover:bg-domus-paper hover:text-domus-accent transition-colors"
                  >
                    <span>Alt + Tab</span>
                    <span className="text-[10px] text-domus-muted">Alternar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendSpecialKey('esc')}
                    className="flex items-center justify-between rounded px-2.5 py-1.5 text-left text-xs font-medium text-domus-ink hover:bg-domus-paper hover:text-domus-accent transition-colors"
                  >
                    <span>Esc</span>
                    <span className="text-[10px] text-domus-muted">Cancelar</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {view && (
            <span className="flex items-center gap-1.5 rounded bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
              <ShieldCheck className="size-3 text-emerald-400" />
              Cifrado X25519
            </span>
          )}
          {view && frame && (
            <span className="rounded bg-domus-paper/90 px-2 py-0.5 font-mono text-[11px] text-domus-muted">
              {frame.width} × {frame.height}
            </span>
          )}
          {view && (
            <Button type="button" size="sm" variant="secondary" onClick={() => setScaleMode(m => m === 'fit' ? 'original' : 'fit')} title={scaleMode === 'fit' ? 'Alternar para resolução original 1:1' : 'Alternar para ajustar à tela'} className="gap-1.5 text-xs">
              <Scaling className="size-3.5" />
              {scaleMode === 'fit' ? 'Ajustado' : 'Original 1:1'}
            </Button>
          )}
          <span className="text-[11px] text-domus-muted hidden lg:inline">Tab mantém navegação local; Esc recolhe.</span>
        </div>
      </div>
      <div className={expanded && view ? 'min-h-0 flex-1 overflow-hidden rounded-lg border border-domus-border bg-domus-bg' : 'aspect-video min-h-56 overflow-hidden rounded-lg border border-domus-border bg-domus-bg'}>
        <RemoteCanvasViewer currentFrame={frame} status={view ? 'connected' : 'ended'} scaleMode={scaleMode} enableIpcDispatch={false} onSessionInput={mayControl ? input : undefined} onSessionBlur={release} />
      </div>
    </>}
    {(error || status.nativeError) && <SupportFailure requestId={status.requestId} onCopy={onCopyDiagnostics}>
      {error || `Compartilhamento interrompido: ${status.nativeError}`}
    </SupportFailure>}
  </section>
}
