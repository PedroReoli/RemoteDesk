import { useEffect, useState, type ReactNode } from 'react'
import { Activity, Check, Clock, Copy, Eye, FolderOpen, Monitor, Pause, Play, Plug, ScrollText, Shield, Sliders, Square, Terminal, Trash2, X, Zap } from 'lucide-react'
import type { AgentPermissions, useMcpPairing } from '../hooks/useMcpPairing'
import { AuthorizedAppsManager } from './AuthorizedAppsManager'
import { AuraSettingsCard } from './AuraSettingsCard'
import { DomusControlBar } from './DomusControlBar'
import { MonitorLayoutPicker } from './MonitorLayoutPicker'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { CollapsibleSection } from './ui/CollapsibleSection'

type Pairing = ReturnType<typeof useMcpPairing>
type SectionKey = 'monitors' | 'permissions' | 'resources' | 'aura' | 'connection' | 'audit'
type AuditFilter = 'all' | 'computer_use' | 'files' | 'apps' | 'errors'

const SECTIONS_KEY = 'domus.agents.sections.v1'
const LOW_RISK_PERMS: AgentPermissions = {
  systemInfo: true, processesRead: true, processesManage: false,
  filesRead: false, filesWrite: false, screenView: false, inputControl: false, executeCatalog: false,
}
const FULL_PERMS: AgentPermissions = {
  systemInfo: true, processesRead: true, processesManage: true,
  filesRead: true, filesWrite: true, screenView: true, inputControl: true, executeCatalog: true,
}

function formatRemaining(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  return `${String(mins).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function countAuthorizedTools(p?: AgentPermissions): number {
  if (!p) return 2
  let n = 2
  if (p.systemInfo) n += 1
  if (p.processesRead) n += 1
  if (p.filesRead) n += 4
  if (p.filesWrite) n += 2
  if (p.screenView) n += 4
  if (p.screenView && p.inputControl) n += 5
  if (p.executeCatalog) n += 19
  return Math.min(38, n)
}

function detectPreset(p?: AgentPermissions): 'low' | 'full' | 'custom' {
  if (!p) return 'custom'
  if (p.systemInfo && p.processesRead && p.processesManage && p.filesRead && p.filesWrite && p.screenView && p.inputControl && p.executeCatalog) return 'full'
  if (p.systemInfo && p.processesRead && !p.processesManage && !p.filesWrite && !p.screenView && !p.inputControl && !p.executeCatalog) return 'low'
  return 'custom'
}

function readSections(): Record<SectionKey, boolean> {
  const defaults: Record<SectionKey, boolean> = {
    monitors: false, permissions: true, resources: false, aura: false, connection: true, audit: false,
  }
  try {
    const raw = window.localStorage.getItem(SECTIONS_KEY)
    return raw ? { ...defaults, ...(JSON.parse(raw) as Partial<Record<SectionKey, boolean>>) } : defaults
  } catch { return defaults }
}

export function AgentsWorkspace({ pairing, connectionCard }: { pairing: Pairing; connectionCard?: ReactNode }) {
  const session = pairing.agentSession
  const effectivePerms = session?.permissions ?? pairing.cachedPrefs.permissions
  const [sections, setSections] = useState<Record<SectionKey, boolean>>(readSections)
  const [customOpen, setCustomOpen] = useState(false)
  const [copiedTerminal, setCopiedTerminal] = useState(false)
  const [auditMode, setAuditMode] = useState<'friendly' | 'terminal'>('friendly')
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all')
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null)
  const [draft, setDraft] = useState<AgentPermissions>(effectivePerms ?? LOW_RISK_PERMS)

  const serverPermsKey = effectivePerms ? JSON.stringify(effectivePerms) : ''
  useEffect(() => {
    if (effectivePerms) setDraft(effectivePerms)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverPermsKey])

  const updateSections = (next: Record<SectionKey, boolean>) => {
    setSections(next)
    try { window.localStorage.setItem(SECTIONS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }
  const toggleSection = (k: SectionKey) => updateSections({ ...sections, [k]: !sections[k] })
  const setAllSections = (open: boolean) =>
    updateSections({ monitors: open, permissions: open, resources: open, aura: open, connection: open, audit: open })

  const controlsDisabled = pairing.busy || !session?.active
  const serverRunning = pairing.status !== 'off' && !!session?.active
  const activePreset = detectPreset(effectivePerms)
  const authorizedToolsCount = countAuthorizedTools(effectivePerms)
  const activeMonitors = session?.active ? session.approvedMonitors : []

  const applyOrSavePreset = (perms: AgentPermissions) => {
    setDraft(perms)
    pairing.saveCachedPermissions(perms)
    if (serverRunning) {
      void pairing.grantAgentPermissions(perms, false)
    } else {
      void pairing.change(true).then(() => pairing.grantAgentPermissions(perms, false))
    }
  }

  const toggle = (key: keyof AgentPermissions, checked: boolean) => {
    setDraft(prev => {
      const next = { ...prev, [key]: checked }
      if (key === 'inputControl' && checked) next.screenView = true
      if (key === 'screenView' && !checked) next.inputControl = false
      if (key === 'filesWrite' && checked) next.filesRead = true
      if (key === 'filesRead' && !checked) next.filesWrite = false
      return next
    })
  }

  const copyTerminalAndConfig = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify({
        client: session?.client ?? null,
        permissions: session?.permissions ?? null,
        controlBar: pairing.controlBar ?? null,
        audit: pairing.agentAudit,
      }, null, 2))
      setCopiedTerminal(true)
      window.setTimeout(() => setCopiedTerminal(false), 2000)
    } catch { /* ignore */ }
  }

  const clientLabel = session?.active
    ? [session.client.clientName || 'Cliente MCP', session.client.mode === 'oauth' ? 'OAuth' : 'Local'].join(' · ')
    : pairing.status === 'off' ? 'Servidor desligado' : 'Aguardando cliente MCP'

  const recentOp = pairing.controlBar?.currentOperation ?? pairing.controlBar?.lastOperation ?? null
  const filteredAudit = [...pairing.agentAudit].reverse().filter(e => {
    if (auditFilter === 'errors') return e.outcome !== 'succeeded'
    if (auditFilter === 'computer_use') return /click|drag|scroll|type|press_key|screenshot|monitor|window/.test(e.tool)
    if (auditFilter === 'files') return /file|directory|patch|workspace/.test(e.tool)
    if (auditFilter === 'apps') return /execute|app|process/.test(e.tool)
    return true
  })

  return (
    <div className="space-y-4">
      <DomusControlBar
        snapshot={pairing.controlBar}
        busy={pairing.busy}
        onPause={() => void pairing.pauseAgentControl()}
        onResume={() => void pairing.resumeAgentControl()}
        onTerminate={() => void pairing.revokeAgentSession()}
      />

      {/* Central de Sessão (sempre visível e compacta) */}
      <Card as="section" aria-labelledby="agents-session-title">
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="agents-session-title" className="text-base font-semibold text-domus-ink">
                  {session?.client.clientName || 'Sessão de Agente MCP'}
                </h2>
                <Badge variant={session?.active ? (session.controlPaused ? 'warning' : 'success') : session?.revoked ? 'danger' : 'neutral'}>
                  {session?.revoked ? 'Revogada' : !session?.active ? 'Aguardando cliente' : session.controlPaused ? 'Controle pausado' : 'Ativo'}
                </Badge>
              </div>
              <p className="text-xs text-domus-muted">{clientLabel}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {session?.controlPaused ? (
                <Button type="button" size="sm" variant="default" disabled={controlsDisabled} onClick={() => void pairing.resumeAgentControl()}>
                  <Play aria-hidden="true" /> Retomar controle
                </Button>
              ) : (
                <Button type="button" size="sm" variant="outline" disabled={controlsDisabled} onClick={() => void pairing.pauseAgentControl()}>
                  <Pause aria-hidden="true" /> Pausar controle
                </Button>
              )}
              <Button type="button" size="sm" variant="danger" disabled={controlsDisabled} onClick={() => void pairing.revokeAgentSession()}>
                <Square aria-hidden="true" /> Encerrar acesso
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-lg border border-domus-border/70 bg-domus-bg/40 px-3 py-2 text-xs">
            <div><span className="text-domus-muted">Permissões</span><p className="font-semibold text-domus-ink">{authorizedToolsCount}/38</p></div>
            <div><span className="text-domus-muted">Monitores</span><p className="font-semibold text-domus-ink">{activeMonitors.length} liberado(s)</p></div>
            <div><span className="text-domus-muted">Sessão</span><p className="font-semibold text-domus-ink">{session?.active ? (session.infinite ? '∞' : formatRemaining(session.remainingSeconds)) : '—'}</p></div>
          </div>

          {/* Atividade atual / última intenção */}
          <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-domus-border/60 bg-domus-surface/50 px-3 py-2.5 text-xs">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-domus-muted">
                <Activity className="size-3.5 text-domus-cyan" aria-hidden="true" />
                <span>Atividade do agente</span>
              </div>
              {recentOp ? (
                <>
                  <p className="font-medium text-domus-ink">{recentOp.intent}</p>
                  <p className="text-[11px] text-domus-muted">
                    {recentOp.factual}
                    {recentOp.outcomeMessage ? ` — ${recentOp.outcomeMessage}` : ''}
                  </p>
                </>
              ) : (
                <p className="text-domus-muted">Nenhuma operação recente registrada nesta sessão.</p>
              )}
            </div>
            {recentOp && (
              <Badge variant={recentOp.lifecycle === 'SUCCEEDED' ? 'success' : recentOp.lifecycle === 'EXECUTING' ? 'neutral' : 'danger'}>
                {recentOp.lifecycle === 'SUCCEEDED' ? 'Concluído' : recentOp.lifecycle === 'EXECUTING' ? 'Executando' : recentOp.lifecycle === 'DENIED' ? 'Bloqueado' : 'Falhou'}
              </Badge>
            )}
          </div>

          {pairing.feedback && <p role="status" className="text-xs text-domus-muted">{pairing.feedback}</p>}
        </CardContent>
      </Card>

      {/* Progressive Disclosure Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <span className="text-xs font-semibold text-domus-muted">Configurações e recursos</span>
        <div className="flex gap-1.5">
          <Button type="button" size="sm" variant="ghost" onClick={() => setAllSections(true)}>Expandir tudo</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAllSections(false)}>Recolher tudo</Button>
        </div>
      </div>

      {/* 1. Monitores e Computer Use */}
      <CollapsibleSection
        id="sec-monitors"
        title="Monitores e Computer Use"
        summary={session?.active ? `${activeMonitors.length} monitor(es) autorizado(s) · ${session.selectedMonitor ? `Foco: ${session.selectedMonitor.name}` : 'Nenhum em foco'}` : `${pairing.cachedPrefs.approvedMonitorIds.length} salvo(s) no cache para próxima sessão`}
        icon={<Monitor className="size-4" />}
        open={sections.monitors}
        onToggle={() => toggleSection('monitors')}
        attention={!!session?.active && activeMonitors.length === 0 && !!session.permissions.screenView}
      >
        <MonitorLayoutPicker
          approvedMonitors={session?.active ? session.approvedMonitors : pairing.cachedPrefs.approvedMonitorIds}
          selectedMonitorId={session?.active ? session.selectedMonitor?.id : pairing.cachedPrefs.selectedMonitorId}
          busy={pairing.busy}
          onToggleMonitor={(id, authorize, select) => void pairing.setMonitorAuthorization(id, authorize, select)}
          onSelectMonitor={(id) => void pairing.setMonitorAuthorization(id, true, true)}
        />
      </CollapsibleSection>

      {/* 2. Permissões e segurança */}
      <CollapsibleSection
        id="sec-permissions"
        title="Permissões e segurança"
        summary={`${activePreset === 'full' ? 'Completo (liberar tudo)' : activePreset === 'low' ? 'Baixo risco' : 'Personalizado'} · ${authorizedToolsCount}/38 ferramentas · ${pairing.durationMinutes === null ? 'Sem limite (∞)' : `${pairing.durationMinutes} min`}`}
        icon={<Shield className="size-4" />}
        open={sections.permissions}
        onToggle={() => toggleSection('permissions')}
      >
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <Button type="button" variant={activePreset === 'low' ? 'default' : 'outline'} disabled={pairing.busy} className="h-auto w-full min-w-0 flex-col items-start gap-1 whitespace-normal p-3 text-left" onClick={() => applyOrSavePreset({ ...LOW_RISK_PERMS, filesRead: !!session?.authorizedDir })}>
              <span className="flex items-center gap-1.5 text-xs font-semibold"><Shield className="size-3.5 shrink-0" aria-hidden="true" /> Baixo risco</span>
              <span className="text-[11px] font-normal leading-snug opacity-80">Somente leitura: sistema, processos e pasta.</span>
            </Button>
            <Button type="button" variant={activePreset === 'full' ? 'default' : 'outline'} disabled={pairing.busy} className="h-auto w-full min-w-0 flex-col items-start gap-1 whitespace-normal p-3 text-left" onClick={() => applyOrSavePreset(FULL_PERMS)}>
              <span className="flex items-center gap-1.5 text-xs font-semibold"><Zap className="size-3.5 shrink-0" aria-hidden="true" /> Completo (liberar tudo)</span>
              <span className="text-[11px] font-normal leading-snug opacity-80">Tela, mouse/teclado, processos, catálogo e arquivos.</span>
            </Button>
            <Button type="button" variant={activePreset === 'custom' ? 'default' : 'outline'} disabled={pairing.busy} className="h-auto w-full min-w-0 flex-col items-start gap-1 whitespace-normal p-3 text-left" onClick={() => setCustomOpen(true)}>
              <span className="flex items-center gap-1.5 text-xs font-semibold"><Sliders className="size-3.5 shrink-0" aria-hidden="true" /> Personalizado…</span>
              <span className="text-[11px] font-normal leading-snug opacity-80">Opções granulares sob medida.</span>
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1 text-xs font-semibold text-domus-muted"><Clock className="size-3.5" aria-hidden="true" /> Duração:</span>
            {([[15, '15 min'], [30, '30 min'], [60, '1 hora'], [240, '4 horas'], [null, 'Infinito (∞)']] as const).map(([mins, label]) => (
              <Button key={label} type="button" size="sm" variant={pairing.durationMinutes === mins ? 'default' : 'outline'} disabled={pairing.busy} onClick={() => void pairing.setSessionDuration(mins)}>{label}</Button>
            ))}
          </div>
        </div>
      </CollapsibleSection>

      {/* 3. Arquivos e aplicativos */}
      <CollapsibleSection
        id="sec-resources"
        title="Arquivos e aplicativos"
        summary={`${session?.workspaces?.length ?? 0} pasta(s) autorizada(s) · Catálogo de aplicativos personalizável`}
        icon={<FolderOpen className="size-4" />}
        open={sections.resources}
        onToggle={() => toggleSection('resources')}
      >
        <div className="space-y-4">
          <div className="space-y-2">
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
                    <Button type="button" size="sm" variant="ghost" disabled={controlsDisabled} onClick={() => void pairing.removeWorkspace(ws.id)}>Revogar</Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-domus-border/60 pt-3">
            <AuthorizedAppsManager busy={pairing.busy} />
          </div>
        </div>
      </CollapsibleSection>

      {/* 4. Aura e controle humano */}
      <CollapsibleSection
        id="sec-aura"
        title="Aura e controle humano"
        summary={`${pairing.auraSettings.enabled ? 'Aura ativa' : 'Aura desativada'} · ${pairing.auraSettings.priorityPolicy === 'human_priority' ? 'Prioridade humana' : pairing.auraSettings.priorityPolicy === 'shared' ? 'Controle compartilhado' : 'Exclusivo temporário'}`}
        icon={<Eye className="size-4" />}
        open={sections.aura}
        onToggle={() => toggleSection('aura')}
      >
        <AuraSettingsCard settings={pairing.auraSettings} busy={pairing.busy} onChange={next => void pairing.updateAuraSettings(next)} />
      </CollapsibleSection>

      {/* 5. Conexão MCP e OAuth */}
      {connectionCard && (
        <CollapsibleSection
          id="sec-connection"
          title="Conexão MCP e OAuth"
          summary={pairing.status === 'paired' ? 'Cliente conectado' : pairing.status === 'waiting' ? 'Servidor ativo aguardando conexão' : 'Servidor desligado'}
          icon={<Plug className="size-4" />}
          open={sections.connection}
          onToggle={() => toggleSection('connection')}
        >
          {connectionCard}
        </CollapsibleSection>
      )}

      {/* 6. Auditoria e diagnóstico */}
      <CollapsibleSection
        id="sec-audit"
        title="Auditoria e diagnóstico"
        summary={`${pairing.agentAudit.length} evento(s) recente(s)`}
        icon={<ScrollText className="size-4" />}
        open={sections.audit}
        onToggle={() => toggleSection('audit')}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {([['all', 'Todas'], ['computer_use', 'Computer Use'], ['files', 'Arquivos'], ['apps', 'Aplicativos'], ['errors', 'Erros']] as const).map(([f, lbl]) => (
                <Button key={f} type="button" size="sm" variant={auditFilter === f ? 'default' : 'outline'} onClick={() => setAuditFilter(f)}>{lbl}</Button>
              ))}
            </div>
            <div className="flex gap-1.5">
              <Button type="button" size="sm" variant="outline" onClick={() => setAuditMode(m => m === 'friendly' ? 'terminal' : 'friendly')}>
                <Terminal className="size-3.5" aria-hidden="true" /> {auditMode === 'friendly' ? 'Modo terminal' : 'Modo amigável'}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => void copyTerminalAndConfig()}>
                {copiedTerminal ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />} {copiedTerminal ? 'Copiado' : 'Copiar'}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={controlsDisabled || pairing.agentAudit.length === 0} onClick={() => void pairing.clearAgentAudit()}>
                <Trash2 className="size-3.5" /> Limpar
              </Button>
            </div>
          </div>

          {auditMode === 'friendly' ? (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto text-xs">
              {filteredAudit.length === 0 ? (
                <li className="text-domus-muted">Nenhum evento registrado para este filtro.</li>
              ) : filteredAudit.map(entry => {
                const openItem = expandedAuditId === entry.correlationId
                return (
                  <li key={entry.correlationId} className="rounded-lg border border-domus-border/70 bg-domus-bg/40 px-3 py-2">
                    <button type="button" className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setExpandedAuditId(openItem ? null : entry.correlationId)}>
                      <div className="min-w-0 flex-1">
                        <span className="font-mono text-[11px] text-domus-muted">{new Date(entry.timestampMs).toLocaleTimeString()}</span>{' '}
                        <span className="font-medium text-domus-ink">{entry.intent || entry.tool}</span>
                      </div>
                      <Badge variant={entry.outcome === 'succeeded' ? 'success' : entry.outcome === 'denied' ? 'warning' : 'danger'}>
                        {entry.outcome === 'succeeded' ? 'OK' : entry.outcome === 'denied' ? 'Bloqueado' : 'Falha'}
                      </Badge>
                    </button>
                    {openItem && (
                      <div className="mt-2 space-y-0.5 border-t border-domus-border/50 pt-1.5 font-mono text-[11px] text-domus-muted">
                        <p>Ferramenta: {entry.tool}{typeof entry.durationMs === 'number' ? ` (${entry.durationMs}ms)` : ''}</p>
                        {entry.factual && <p>Operação real: {entry.factual}</p>}
                        <p>Resultado: {entry.summary}</p>
                        <p>ID: {entry.correlationId}</p>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="domus-scroll max-h-64 overflow-y-auto rounded-xl border border-domus-border bg-[#0b0f14] p-3 font-mono text-xs leading-6 text-[#d4e0ed]">
              {filteredAudit.length === 0 ? (
                <p className="text-slate-400">$ aguardando chamadas MCP…</p>
              ) : (
                <ul className="space-y-1">
                  {filteredAudit.map(entry => (
                    <li key={entry.correlationId} className="break-words">
                      <span className="text-slate-500">[{new Date(entry.timestampMs).toLocaleTimeString()}]</span>{' '}
                      <span className={entry.outcome === 'succeeded' ? 'text-emerald-400' : entry.outcome === 'denied' ? 'text-amber-300' : 'text-rose-400'}>[{entry.outcome.toUpperCase()}]</span>{' '}
                      <span className="text-cyan-300">{entry.tool}</span>{' '}
                      {entry.intent && <span className="text-sky-200">"{entry.intent}" </span>}
                      <span className="text-slate-300">— {entry.summary}</span>{' '}
                      <span className="text-slate-500">({entry.correlationId})</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </CollapsibleSection>

      {customOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="custom-perms-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-domus-border bg-domus-surface p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 id="custom-perms-title" className="text-base font-semibold text-domus-ink">Permissões personalizadas</h2>
                <p className="text-xs text-domus-muted">Escolha exatamente o que o agente MCP pode acessar nesta sessão.</p>
              </div>
              <Button type="button" size="icon" variant="ghost" aria-label="Fechar" onClick={() => setCustomOpen(false)}><X className="size-4" /></Button>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {([
                ['systemInfo', 'Informações do sistema'],
                ['processesRead', 'Listar processos'],
                ['processesManage', 'Encerrar/reiniciar apps'],
                ['filesRead', 'Ler pasta autorizada'],
                ['filesWrite', 'Criar/editar arquivos'],
                ['screenView', 'Ver tela e monitores'],
                ['inputControl', 'Controlar mouse e teclado'],
                ['executeCatalog', 'Catálogo administrativo'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-xs">
                  <Checkbox disabled={pairing.busy} checked={draft[key]} onChange={e => toggle(key, e.target.checked)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCustomOpen(false)}>Cancelar</Button>
              <Button type="button" disabled={pairing.busy} onClick={() => { setCustomOpen(false); applyOrSavePreset(draft) }}>Aplicar permissões</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
