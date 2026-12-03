import { useEffect, useState } from 'react'
import { Check, Clock, Copy, FolderOpen, Monitor, Pause, Play, Shield, ShieldAlert, Sliders, Square, Terminal, Trash2, X, Zap } from 'lucide-react'
import type { AgentPermissions, useMcpPairing } from '../hooks/useMcpPairing'
import { AuraSettingsCard } from './AuraSettingsCard'
import { DomusControlBar } from './DomusControlBar'
import { MonitorLayoutPicker } from './MonitorLayoutPicker'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'

type Pairing = ReturnType<typeof useMcpPairing>

const LOW_RISK_PERMS: AgentPermissions = {
  systemInfo: true,
  processesRead: true,
  processesManage: false,
  filesRead: false,
  filesWrite: false,
  screenView: false,
  inputControl: false,
  executeCatalog: false,
}

const FULL_PERMS: AgentPermissions = {
  systemInfo: true,
  processesRead: true,
  processesManage: true,
  filesRead: true,
  filesWrite: true,
  screenView: true,
  inputControl: true,
  executeCatalog: true,
}

function formatRemaining(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function samePerms(a: AgentPermissions, b: AgentPermissions): boolean {
  return (Object.keys(a) as (keyof AgentPermissions)[]).every(k => a[k] === b[k])
}

export function AgentsWorkspace({ pairing }: { pairing: Pairing }) {
  const session = pairing.agentSession
  const effectivePerms = session?.permissions ?? pairing.cachedPrefs.permissions
  const [customOpen, setCustomOpen] = useState(false)
  const [copiedTerminal, setCopiedTerminal] = useState(false)
  const [draft, setDraft] = useState<AgentPermissions>(effectivePerms ?? LOW_RISK_PERMS)

  const serverPermsKey = effectivePerms ? JSON.stringify(effectivePerms) : ''
  useEffect(() => {
    if (effectivePerms) {
      setDraft(effectivePerms)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverPermsKey])

  const controlsDisabled = pairing.busy || !session?.active
  const serverRunning = pairing.status !== 'off' && !!session?.active

  const applyOrSavePreset = (perms: AgentPermissions) => {
    setDraft(perms)
    pairing.saveCachedPermissions(perms)
    if (serverRunning) {
      void pairing.grantAgentPermissions(perms, false)
    } else {
      void pairing.change(true).then(() => pairing.grantAgentPermissions(perms, false))
    }
  }

  const clientLabel = session
    ? [session.client.clientName || 'Cliente MCP', session.client.subject, session.client.clientId]
        .filter(Boolean)
        .join(' · ')
    : 'Aguardando conexão do cliente MCP'

  const toggle = (key: keyof AgentPermissions, checked: boolean) => {
    setDraft(prev => {
      const next = { ...prev, [key]: checked }
      if (key === 'inputControl' && checked) next.screenView = true
      if (key === 'screenView' && !checked) next.inputControl = false
      if (key === 'filesWrite' && checked) next.filesRead = true
      if (key === 'filesRead' && !checked) next.filesWrite = false
      if (key === 'processesManage' && checked) next.processesRead = true
      if (key === 'processesRead' && !checked) next.processesManage = false
      return next
    })
  }

  const activePreset = !session?.permissions
    ? null
    : samePerms(session.permissions, FULL_PERMS)
      ? 'full'
      : samePerms(session.permissions, LOW_RISK_PERMS)
        ? 'low'
        : 'custom'

  const copyTerminalAndConfig = async () => {
    const payload = {
      session: session
        ? {
            active: session.active,
            revoked: session.revoked,
            controlPaused: session.controlPaused,
            remainingSeconds: session.remainingSeconds,
            client: session.client,
            permissions: session.permissions,
            selectedMonitor: session.selectedMonitor,
            authorizedDir: session.authorizedDir,
          }
        : null,
      terminalLogs: pairing.agentAudit.map(entry => ({
        time: new Date(entry.timestampMs).toISOString(),
        outcome: entry.outcome,
        tool: entry.tool,
        summary: entry.summary,
        correlationId: entry.correlationId,
      })),
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
      setCopiedTerminal(true)
      window.setTimeout(() => setCopiedTerminal(false), 2000)
    } catch { /* ignore clipboard errors in headless tests */ }
  }

  return (
    <div className="space-y-4">
      <DomusControlBar
        snapshot={pairing.controlBar}
        busy={pairing.busy}
        onPause={() => void pairing.pauseAgentControl()}
        onResume={() => void pairing.resumeAgentControl()}
        onTerminate={() => void pairing.revokeAgentSession()}
      />
      <Card as="section" aria-labelledby="agents-session-title">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle id="agents-session-title">Sessão de Agente MCP</CardTitle>
              <CardDescription>{clientLabel}</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={session?.active ? (session.controlPaused ? 'warning' : 'success') : 'neutral'}>
                {session?.revoked
                  ? 'Revogada'
                  : !session?.active
                    ? 'Aguardando cliente'
                    : session.controlPaused
                      ? 'Controle pausado'
                      : 'Ativa'}
              </Badge>
              {session?.active && (
                <Badge variant="neutral" aria-label="Tempo restante da sessão">
                  Restante: {session.infinite ? '∞ (Sem limite)' : formatRemaining(session.remainingSeconds)}
                </Badge>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {session?.controlPaused ? (
              <Button type="button" variant="outline" disabled={controlsDisabled} onClick={() => void pairing.resumeAgentControl()}>
                <Play aria-hidden="true" /> Retomar controle
              </Button>
            ) : (
              <Button type="button" variant="outline" disabled={controlsDisabled} onClick={() => void pairing.pauseAgentControl()}>
                <Pause aria-hidden="true" /> Pausar controle
              </Button>
            )}
            <Button type="button" variant="danger" disabled={controlsDisabled} onClick={() => void pairing.revokeAgentSession()}>
              <Square aria-hidden="true" /> Encerrar acesso
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-domus-muted">
              <Clock className="size-3.5" aria-hidden="true" /> Duração da sessão:
            </span>
            {([
              [15, '15 min'],
              [30, '30 min'],
              [60, '1 hora'],
              [240, '4 horas'],
              [null, 'Infinito (∞)'],
            ] as const).map(([mins, label]) => (
              <Button
                key={label}
                type="button"
                size="sm"
                variant={pairing.durationMinutes === mins ? 'default' : 'outline'}
                disabled={pairing.busy}
                onClick={() => void pairing.setSessionDuration(mins)}
              >
                {label}
              </Button>
            ))}
          </div>

          <dl className="grid gap-3 rounded-xl border border-domus-border p-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-domus-muted">Monitor em foco atual</dt>
              <dd className="mt-1 flex items-center gap-1.5">
                <Monitor className="size-3.5 text-domus-cyan" aria-hidden="true" />
                {session?.selectedMonitor
                  ? `${session.selectedMonitor.name} (ID ${session.selectedMonitor.id} · ${session.selectedMonitor.width}×${session.selectedMonitor.height})`
                  : 'Nenhum monitor autorizado'}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-domus-muted">Pasta autorizada</dt>
              <dd className="mt-1 flex items-center gap-1.5 break-all">
                <FolderOpen className="size-3.5 shrink-0 text-domus-cyan" aria-hidden="true" />
                {session?.authorizedDir ?? 'Nenhuma pasta selecionada'}
              </dd>
            </div>
          </dl>

          <MonitorLayoutPicker
            approvedMonitors={session?.approvedMonitors ?? pairing.cachedPrefs.approvedMonitorIds}
            selectedMonitorId={session?.selectedMonitor?.id ?? pairing.cachedPrefs.selectedMonitorId}
            busy={pairing.busy}
            onToggleMonitor={(id, authorize, select) => void pairing.setMonitorAuthorization(id, authorize, select)}
            onSelectMonitor={(id) => void pairing.setMonitorAuthorization(id, true, true)}
          />

          {pairing.feedback && <p role="status" className="text-xs text-domus-muted">{pairing.feedback}</p>}
        </CardContent>
      </Card>

      <Card as="section" aria-labelledby="agents-perms-title">
        <CardHeader>
          <CardTitle id="agents-perms-title">Nível de permissão no Windows</CardTitle>
          <CardDescription>
            Escolha o nível de acesso local para esta sessão sem precisar recadastrar o plugin no ChatGPT.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2.5 sm:grid-cols-3">
            <Button
              type="button"
              variant={activePreset === 'low' ? 'default' : 'outline'}
              disabled={pairing.busy}
              className="h-auto w-full min-w-0 flex-col items-start justify-start gap-1.5 whitespace-normal p-3.5 text-left"
              onClick={() => applyOrSavePreset({ ...LOW_RISK_PERMS, filesRead: !!session?.authorizedDir })}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold"><Shield className="size-3.5 shrink-0" aria-hidden="true" /> Baixo risco</span>
              <span className="text-[11px] font-normal leading-snug opacity-80">Somente leitura: sistema, processos e pasta autorizada.</span>
            </Button>

            <Button
              type="button"
              variant={activePreset === 'full' ? 'default' : 'outline'}
              disabled={pairing.busy}
              className="h-auto w-full min-w-0 flex-col items-start justify-start gap-1.5 whitespace-normal p-3.5 text-left"
              onClick={() => applyOrSavePreset(FULL_PERMS)}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold"><Zap className="size-3.5 shrink-0" aria-hidden="true" /> Completo (liberar tudo)</span>
              <span className="text-[11px] font-normal leading-snug opacity-80">Tela, mouse/teclado, processos, catálogo e arquivos.</span>
            </Button>

            <Button
              type="button"
              variant={activePreset === 'custom' ? 'default' : 'outline'}
              disabled={pairing.busy}
              className="h-auto w-full min-w-0 flex-col items-start justify-start gap-1.5 whitespace-normal p-3.5 text-left"
              onClick={() => setCustomOpen(true)}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold"><Sliders className="size-3.5 shrink-0" aria-hidden="true" /> Personalizado…</span>
              <span className="text-[11px] font-normal leading-snug opacity-80">Abre as opções granulares em um painel dedicado.</span>
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" className="h-auto whitespace-normal py-1.5 text-left" disabled={controlsDisabled} onClick={() => void pairing.addWorkspace(true)}>
              <FolderOpen aria-hidden="true" /> Adicionar pasta (somente leitura)…
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-auto whitespace-normal py-1.5 text-left" disabled={controlsDisabled} onClick={() => void pairing.addWorkspace(false)}>
              <FolderOpen aria-hidden="true" /> Adicionar pasta (leitura e escrita)…
            </Button>
          </div>
          {session?.workspaces && session.workspaces.length > 0 && (
            <ul className="space-y-1.5 text-xs">
              {session.workspaces.map(ws => (
                <li key={ws.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-domus-border px-2.5 py-1.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge variant={ws.readOnly ? 'neutral' : 'warning'}>{ws.readOnly ? 'Leitura' : 'Leitura/Escrita'}</Badge>
                    <span className="truncate font-mono text-[11px]">{ws.path}</span>
                  </div>
                  <Button type="button" size="sm" variant="ghost" disabled={controlsDisabled} onClick={() => void pairing.removeWorkspace(ws.id)}>
                    Revogar
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <Alert variant="info" className="text-xs">
            <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
            <span>Fechar a janela, perder o canal ou encerrar a sessão bloqueia novas ações e libera teclas e botões pressionados.</span>
          </Alert>
        </CardContent>
      </Card>

      {customOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="custom-perms-modal-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-domus-border bg-domus-surface p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 id="custom-perms-modal-title" className="text-sm font-semibold">Permissões personalizadas do agente</h2>
              <Button type="button" size="icon" variant="ghost" aria-label="Fechar permissões personalizadas" onClick={() => setCustomOpen(false)}>
                <X aria-hidden="true" />
              </Button>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-xs">
                <Checkbox disabled={pairing.busy} checked={draft.systemInfo} onChange={e => toggle('systemInfo', e.target.checked)} />
                <span>Informações do sistema</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox disabled={pairing.busy} checked={draft.processesRead} onChange={e => toggle('processesRead', e.target.checked)} />
                <span>Listar processos</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox disabled={pairing.busy} checked={draft.processesManage} onChange={e => toggle('processesManage', e.target.checked)} />
                <span>Encerrar/reiniciar apps</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox disabled={pairing.busy} checked={draft.filesRead} onChange={e => toggle('filesRead', e.target.checked)} />
                <span>Ler pasta autorizada</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox disabled={pairing.busy} checked={draft.filesWrite} onChange={e => toggle('filesWrite', e.target.checked)} />
                <span>Criar/editar arquivos</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox disabled={pairing.busy} checked={draft.screenView} onChange={e => toggle('screenView', e.target.checked)} />
                <span>Ver tela e monitores</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox disabled={pairing.busy} checked={draft.inputControl} onChange={e => toggle('inputControl', e.target.checked)} />
                <span>Controlar mouse e teclado</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <Checkbox disabled={pairing.busy} checked={draft.executeCatalog} onChange={e => toggle('executeCatalog', e.target.checked)} />
                <span>Catálogo administrativo</span>
              </label>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCustomOpen(false)}>Cancelar</Button>
              <Button type="button" disabled={pairing.busy} onClick={() => {
                setCustomOpen(false)
                applyOrSavePreset(draft)
              }}>
                Aplicar permissões
              </Button>
            </div>
          </div>
        </div>
      )}

      <AuraSettingsCard
        settings={pairing.auraSettings}
        busy={pairing.busy}
        onChange={next => void pairing.updateAuraSettings(next)}
      />

      <section aria-labelledby="agents-audit-title" className="overflow-hidden rounded-xl border border-domus-border bg-[#0b0f14] text-[#d4e0ed] shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#121821] px-3.5 py-2">
          <div className="flex items-center gap-2">
            <span className="flex gap-1.5" aria-hidden="true">
              <span className="size-2.5 rounded-full bg-rose-500/80" />
              <span className="size-2.5 rounded-full bg-amber-400/80" />
              <span className="size-2.5 rounded-full bg-emerald-400/80" />
            </span>
            <Terminal className="size-3.5 text-cyan-400" aria-hidden="true" />
            <h2 id="agents-audit-title" className="font-mono text-xs font-semibold text-slate-200">remotedesk-agent-audit</h2>
          </div>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 font-mono text-[11px] text-slate-200 hover:bg-white/10" onClick={() => void copyTerminalAndConfig()}>
              {copiedTerminal ? <Check className="size-3.5 text-emerald-400" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
              {copiedTerminal ? 'Copiado' : 'Copiar'}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={controlsDisabled || pairing.agentAudit.length === 0} className="h-7 px-2 font-mono text-[11px] text-slate-200 hover:bg-white/10" onClick={() => void pairing.clearAgentAudit()}>
              <Trash2 className="size-3.5" aria-hidden="true" /> Limpar
            </Button>
          </div>
        </div>
        <div className="domus-scroll max-h-64 overflow-y-auto p-3 font-mono text-xs leading-6">
          {pairing.agentAudit.length === 0 ? (
            <p className="text-slate-400">$ aguardando chamadas MCP…</p>
          ) : (
            <ul className="space-y-1">
              {[...pairing.agentAudit].reverse().map(entry => {
                const badgeColor = entry.outcome === 'succeeded' ? 'text-emerald-400' : entry.outcome === 'denied' ? 'text-amber-300' : 'text-rose-400'
                return (
                  <li key={entry.correlationId} className="break-words">
                    <span className="text-slate-500">[{new Date(entry.timestampMs).toLocaleTimeString()}]</span>{' '}
                    <span className={badgeColor}>[{entry.outcome.toUpperCase()}]</span>{' '}
                    <span className="text-cyan-300">{entry.tool}</span>{' '}
                    {entry.intent && <span className="text-sky-200">"{entry.intent}" </span>}
                    {entry.factual && <span className="text-slate-400">[{entry.factual}] </span>}
                    <span className="text-slate-300">— {entry.summary}</span>{' '}
                    {typeof entry.durationMs === 'number' && <span className="text-slate-500">({entry.durationMs}ms) </span>}
                    <span className="text-slate-500">({entry.correlationId})</span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  )
}
