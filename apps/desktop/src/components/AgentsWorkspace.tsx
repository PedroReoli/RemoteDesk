import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Activity, Check, Clock, FolderOpen, Monitor, Pause, Play, Shield, Sliders, Square, Terminal, Trash2, X, Zap } from 'lucide-react'
import type { AgentPermissions, AgentProfileChoice, useMcpPairing } from '../hooks/useMcpPairing'
import { AuthorizedAppsManager } from './AuthorizedAppsManager'
import { AgentDiagnostics } from './AgentDiagnostics'
import { AuraSettingsCard } from './AuraSettingsCard'
import { MonitorLayoutPicker } from './MonitorLayoutPicker'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { ConfirmAction } from './ui/confirm-action'

type Pairing = ReturnType<typeof useMcpPairing>
const PANELS = [['permissions', 'Permissões', Shield], ['monitors', 'Monitores', Monitor], ['aura', 'Aura e atalhos', Sliders]] as const
type Panel = typeof PANELS[number][0]
type AuditFilter = 'all' | 'computer_use' | 'files' | 'apps' | 'errors'

const LOW_RISK_PERMS: AgentPermissions = {
  systemInfo: true, processesRead: true, processesManage: false,
  filesRead: false, filesWrite: false, screenView: false, inputControl: false, executeCatalog: false,
}
const FULL_PERMS: AgentPermissions = {
  systemInfo: true, processesRead: true, processesManage: true,
  filesRead: true, filesWrite: true, screenView: true, inputControl: true, executeCatalog: true,
}
const PROFILE_LABEL = { low: 'Baixo risco', full: 'Completo', custom: 'Personalizado' }

function formatRemaining(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  return `${String(mins).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function detectPreset(p?: AgentPermissions): 'low' | 'full' | 'custom' | null {
  if (!p || !Object.values(p).some(Boolean)) return null
  if (p.systemInfo && p.processesRead && p.processesManage && p.filesRead && p.filesWrite && p.screenView && p.inputControl && p.executeCatalog) return 'full'
  if (p.systemInfo && p.processesRead && !p.processesManage && !p.filesRead && !p.filesWrite && !p.screenView && !p.inputControl && !p.executeCatalog) return 'low'
  return 'custom'
}

export function AgentsWorkspace({ pairing, connectionCard }: { pairing: Pairing; connectionCard?: ReactNode }) {
  const session = pairing.agentSession
  const connected = pairing.status === 'paired' && session?.active === true
  const effectivePerms = connected ? session.permissions : undefined
  const [panel, setPanel] = useState<Panel>('permissions')
  const [customOpen, setCustomOpen] = useState(false)
  const [auditMode, setAuditMode] = useState<'friendly' | 'terminal'>('terminal')
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all')
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null)
  const [customDraft, setCustomDraft] = useState<AgentPermissions>(effectivePerms ?? LOW_RISK_PERMS)
  const customTrigger = useRef<HTMLButtonElement>(null)
  const customHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (customOpen) customHeading.current?.focus()
  }, [customOpen])
  function closeCustom() {
    setCustomOpen(false)
    customTrigger.current?.focus()
  }
  const { preparedMonitor, setPreparedMonitor } = pairing

  const controlsDisabled = pairing.busy || !connected
  const effectivePreset = detectPreset(effectivePerms)
  const choice = pairing.profileChoice
  const chosenPreset = choice?.profile
  const authorizedCount = Object.values(effectivePerms ?? {}).filter(Boolean).length
  const activeMonitors = connected ? session.approvedMonitors : []
  const fullNeedsMonitor = effectivePreset === 'full' && (!session?.selectedMonitor || !activeMonitors.length)
  const activePreset = fullNeedsMonitor ? null : effectivePreset
  const selectedPreset = chosenPreset ?? activePreset
  const focusedMonitor = connected && session.selectedMonitor && activeMonitors.includes(session.selectedMonitor.id)
    ? session.selectedMonitor : null
  const canAuthorizeSavedFull = connected && (chosenPreset === 'full' || effectivePreset === 'full') && activePreset !== 'full'
  const chooseProfile = (profile: AgentProfileChoice['profile'], permissions: AgentPermissions) => {
    setCustomOpen(false)
    pairing.requestProfile({ profile, permissions }, preparedMonitor ?? undefined)
  }

  const toggle = (key: keyof AgentPermissions, checked: boolean) => {
    setCustomDraft(prev => {
      const next = { ...prev, [key]: checked }
      if (key === 'inputControl' && checked) next.screenView = true
      if (key === 'screenView' && !checked) next.inputControl = false
      if (key === 'filesWrite' && checked) next.filesRead = true
      if (key === 'filesRead' && !checked) next.filesWrite = false
      return next
    })
  }

  const clientLabel = connected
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
    <div className="domus-agents-workspace domus-motion-enter">
      <div className="domus-agents-overview">
      {connectionCard}

      <Card as="section" aria-labelledby="agents-session-title" className="domus-agent-status shadow-none">
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="agents-session-title" className="text-base font-semibold text-domus-ink">
                  {connected ? session.client.clientName || 'Cliente MCP' : 'Sessão de agente'}
                </h2>
                <Badge variant={connected ? (session.controlPaused ? 'warning' : 'success') : session?.revoked ? 'danger' : 'neutral'}>
                  {pairing.status === 'off' ? 'Desligada' : session?.revoked ? 'Revogada' : !connected ? 'Aguardando cliente' : session.controlPaused ? 'Controle pausado' : 'Conectada'}
                </Badge>
              </div>
              {connected && <p className="break-words text-xs text-domus-muted">{clientLabel}</p>}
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
                <Square aria-hidden="true" /> Encerrar sessão do agente
              </Button>
            </div>
          </div>

          <div aria-label="Resumo da sessão do agente" className="grid grid-cols-2 gap-3 border-t border-domus-border/70 pt-3 text-xs sm:grid-cols-4">
            <div><span className="text-domus-muted">Perfil ativo</span><p className="font-semibold text-domus-ink">{activePreset ? PROFILE_LABEL[activePreset] : !connected ? '—' : fullNeedsMonitor ? 'Monitores pendentes' : 'Aguardando autorização'}</p><p className="text-domus-muted">{authorizedCount} de 8 permissões</p></div>
            <div><span className="text-domus-muted">Monitores</span><p className="font-semibold text-domus-ink">{activeMonitors.length} autorizados</p></div>
            <div className="min-w-0"><span className="text-domus-muted">Monitor em foco</span><p className="break-words font-semibold text-domus-ink">{focusedMonitor?.name ?? 'Nenhum'}</p></div>
            <div><span className="text-domus-muted">Sessão</span><p className="font-semibold text-domus-ink">{connected ? (session.infinite ? '∞' : formatRemaining(session.remainingSeconds)) : '—'}</p></div>
          </div>
          {canAuthorizeSavedFull && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-domus-border/70 px-3 py-2">
            <p className="text-xs text-domus-muted">O perfil Completo inclui todos os monitores atuais e as permissões operacionais do agente nesta sessão.</p>
            <Button type="button" size="sm" disabled={controlsDisabled} onClick={() => chooseProfile('full', FULL_PERMS)}>
              Autorizar Completo nesta sessão
            </Button>
          </div>}

          {/* Atividade atual / última intenção */}
          {recentOp && <div className="flex flex-wrap items-start justify-between gap-2 border-t border-domus-border pt-2 text-xs">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 font-semibold text-domus-muted">
                <Activity className="size-3.5 text-domus-cyan" aria-hidden="true" />
                <span>Atividade do agente</span>
              </div>
                  <p className="font-medium text-domus-ink">{recentOp.intent}</p>
                  <p className="text-[11px] text-domus-muted">
                    {recentOp.factual}
                    {recentOp.outcomeMessage ? ` — ${recentOp.outcomeMessage}` : ''}
                  </p>
            </div>
            {recentOp && (
              <Badge variant={recentOp.lifecycle === 'SUCCEEDED' ? 'success' : recentOp.lifecycle === 'EXECUTING' ? 'neutral' : 'danger'}>
                {recentOp.lifecycle === 'SUCCEEDED' ? 'Concluído' : recentOp.lifecycle === 'EXECUTING' ? 'Executando' : recentOp.lifecycle === 'DENIED' ? 'Bloqueado' : 'Falhou'}
              </Badge>
            )}
          </div>}

          {pairing.feedback && <p role="status" className="text-xs text-domus-muted">{pairing.feedback}</p>}
        </CardContent>
      </Card>
      </div>

      <div className="domus-agent-config">
      <nav aria-label="Configuração dos agentes" className="domus-agent-navigation">
        {PANELS.map(([key, label, Icon]) => (
          <Button key={key} type="button" variant={panel === key ? 'secondary' : 'ghost'} aria-pressed={panel === key} onClick={() => { setCustomOpen(false); setPanel(key) }}>
            <Icon aria-hidden="true" /> {label}
          </Button>
        ))}
      </nav>

      {panel === 'monitors' && <Card as="section" aria-label="Monitores autorizados"><CardContent className="domus-motion-enter p-4">
        {!connected && <p className="mb-3 text-sm text-domus-muted">Escolha a tela para preparar o acesso. Conecte um cliente MCP para autorizar o compartilhamento.</p>}
        <MonitorLayoutPicker
          approvedMonitors={activeMonitors}
          selectedMonitorId={connected ? session.selectedMonitor?.id : undefined}
          preparedMonitorId={preparedMonitor}
          connected={connected}
          busy={pairing.busy}
          onPrepareMonitor={setPreparedMonitor}
          onAuthorizeFull={chosenPreset === 'full' || effectivePreset === 'full'
            ? () => chooseProfile('full', FULL_PERMS) : undefined}
          fullActionInHeader={canAuthorizeSavedFull}
          onToggleMonitor={(id, authorize, select) => void pairing.setMonitorAuthorization(id, authorize, select)}
          onSelectMonitor={(id) => void pairing.setMonitorAuthorization(id, true, true)}
        />
      </CardContent></Card>}

      {panel === 'permissions' && <Card as="section" aria-label="Permissões da sessão"><CardContent className="domus-motion-enter space-y-4 p-4">
        <div>
          <h2 className="text-base font-semibold">Permissões da sessão</h2>
          <p className="text-sm text-domus-muted">{connected
            ? `Ao selecionar um perfil abaixo, você autoriza ${session.client.clientName || 'o cliente MCP conectado'} a usar o acesso descrito durante esta sessão.`
            : 'Escolha um perfil para preparar o acesso. Autorize depois que o cliente conectar.'}</p>
        </div>
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <Button type="button" aria-pressed={selectedPreset === 'low'} data-selected={selectedPreset === 'low'} variant="outline" disabled={pairing.busy} className="domus-agent-profile h-auto w-full min-w-0 flex-col items-start gap-1 whitespace-normal p-3 text-left" onClick={() => chooseProfile('low', LOW_RISK_PERMS)}>
              <span className="flex w-full items-center gap-1.5 text-xs font-semibold"><Shield className="size-3.5 shrink-0" aria-hidden="true" /> Baixo risco {selectedPreset === 'low' && <Check className="ml-auto text-domus-accent" aria-hidden="true" />}</span>
              <span className="text-[11px] font-normal leading-snug opacity-80">Consulta de sistema e processos.</span>
            </Button>
            <Button type="button" aria-pressed={selectedPreset === 'full'} data-selected={selectedPreset === 'full'} variant="outline" disabled={pairing.busy} className="domus-agent-profile h-auto w-full min-w-0 flex-col items-start gap-1 whitespace-normal p-3 text-left" onClick={() => chooseProfile('full', FULL_PERMS)}>
              <span className="flex w-full items-center gap-1.5 text-xs font-semibold"><Zap className="size-3.5 shrink-0" aria-hidden="true" /> Completo {selectedPreset === 'full' && <Check className="ml-auto text-domus-accent" aria-hidden="true" />}</span>
              <span className="text-[11px] font-normal leading-snug opacity-80">Todos os monitores atuais, mouse, teclado, processos, catálogo e navegador isolado. Arquivos nas pastas autorizadas.</span>
            </Button>
            <Button ref={customTrigger} type="button" aria-expanded={customOpen} aria-controls={customOpen ? 'custom-permissions-drawer' : undefined} aria-pressed={selectedPreset === 'custom'} data-selected={selectedPreset === 'custom'} variant="outline" disabled={pairing.busy} className="domus-agent-profile h-auto w-full min-w-0 flex-col items-start gap-1 whitespace-normal p-3 text-left" onClick={() => { setCustomDraft(choice?.profile === 'custom' ? choice.permissions : effectivePerms ?? LOW_RISK_PERMS); setCustomOpen(true) }}>
              <span className="flex w-full items-center gap-1.5 text-xs font-semibold"><Sliders className="size-3.5 shrink-0" aria-hidden="true" /> Personalizado… {selectedPreset === 'custom' && <Check className="ml-auto text-domus-accent" aria-hidden="true" />}</span>
              <span className="text-[11px] font-normal leading-snug opacity-80">Escolha cada permissão.</span>
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span role="status" className="text-domus-muted">
              {pairing.profilePending && chosenPreset && <span className="mr-3 font-medium text-domus-ink">{PROFILE_LABEL[chosenPreset]} · {connected ? 'selecione o perfil para autorizar.' : 'aguardando cliente.'}</span>}
              {fullNeedsMonitor ? 'Completo · compartilhamento de monitores pendente.' : activePreset ? `Perfil ativo: ${PROFILE_LABEL[activePreset]}` : chosenPreset && !pairing.profilePending
                ? `Perfil ${pairing.rememberDecision ? 'salvo' : 'selecionado'}: ${PROFILE_LABEL[chosenPreset]}. Selecione-o para solicitar acesso.`
                : 'Nenhuma permissão concedida.'}
            </span>
            {pairing.profilePending && <Button type="button" size="sm" variant="ghost" onClick={pairing.cancelProfileRequest}>Cancelar solicitação</Button>}
          </div>
          {effectivePerms?.filesRead && !session?.workspaces?.length && <p className="text-xs text-domus-muted">Para compartilhar arquivos, adicione uma pasta na seção abaixo.</p>}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1 text-xs font-semibold text-domus-muted"><Clock className="size-3.5" aria-hidden="true" /> Duração:</span>
            {([[15, '15 min'], [30, '30 min'], [60, '1 hora'], [240, '4 horas'], [null, 'Infinito (∞)']] as const).map(([mins, label]) => (
              <Button key={label} type="button" size="sm" variant={pairing.durationMinutes === mins ? 'default' : 'outline'} disabled={pairing.busy} onClick={() => void pairing.setSessionDuration(mins)}>{label}</Button>
            ))}
          </div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={pairing.rememberDecision} onChange={event => pairing.setRememberDecision(event.target.checked)} />
            <span>Lembrar minhas escolhas neste PC
              <small className="mt-1 block text-xs text-domus-muted">Guarda o perfil, a duração e os monitores escolhidos para a próxima configuração.</small>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={pairing.auraSettings.showInRecordings}
              onChange={event => void pairing.updateAuraSettings({ ...pairing.auraSettings, showInRecordings: event.target.checked })} />
            <span>Mostrar a aura em gravações de tela
              <small className="mt-1 block text-xs text-domus-muted">Inclui o contorno, os indicadores e a barra de atividade nas capturas de tela compatíveis.</small>
            </span>
          </label>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={pairing.rememberAuthorization} disabled={pairing.busy || session?.client.mode !== 'oauth'}
                onChange={event => pairing.setRememberAuthorization(event.target.checked)} />
              <span>Ao autorizar, permitir retomada depois de sair
                <small className="mt-1 block text-xs text-domus-muted">Conecte via OAuth e confirme um perfil. Ao usar Sair com segurança, o mesmo cliente pode voltar pelo tempo restante, até sete dias. Pastas precisam de autorização novamente.</small>
              </span>
            </label>
            <Button type="button" size="sm" variant="outline" disabled={pairing.busy} onClick={() => void pairing.forgetAuthorization()}>Remover autorização guardada</Button>
          </div>
        </div>
        {effectivePerms?.screenView && <p className="text-sm text-domus-muted">
          Troque o monitor em foco ou retire acesso em <Button type="button" size="sm" variant="outline" onClick={() => setPanel('monitors')}>Monitores</Button>.
        </p>}
        <details className="space-y-3 rounded-xl border border-domus-border p-3">
          <summary className="cursor-pointer rounded text-sm font-medium focus-visible:outline focus-visible:outline-domus-accent">Pastas adicionais e catálogo de aplicativos</summary>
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
                    <ConfirmAction size="sm" variant="danger" heading="Revogar acesso à pasta?" consequence="O agente perderá o acesso a esta pasta na sessão atual. Os arquivos da pasta serão preservados." disabled={controlsDisabled} onConfirm={() => void pairing.removeWorkspace(ws.id)}>Revogar</ConfirmAction>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-domus-border/60 pt-3">
            <AuthorizedAppsManager busy={pairing.busy} />
          </div>
        </div>
        </details>
      </CardContent></Card>}

      {panel === 'aura' && <Card as="section" aria-label="Aura e controle humano" className="domus-aura-panel"><CardContent className="domus-motion-enter p-4">
        <AuraSettingsCard settings={pairing.auraSettings} busy={pairing.busy} onChange={next => void pairing.updateAuraSettings(next)} />
      </CardContent></Card>}
      </div>

      <Card as="section" aria-labelledby="agent-audit-title"><CardContent className="space-y-3 p-4">
        <h2 id="agent-audit-title" className="text-base font-semibold">Auditoria e diagnóstico</h2>
        <AgentDiagnostics />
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
              <ConfirmAction size="sm" variant="danger" heading="Limpar auditoria do agente?" consequence="Os eventos de auditoria desta sessão serão removidos da lista." disabled={controlsDisabled || pairing.agentAudit.length === 0} onConfirm={() => void pairing.clearAgentAudit()}>
                <Trash2 className="size-3.5" /> Limpar
              </ConfirmAction>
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
            <div role="log" aria-label="Terminal de auditoria" aria-live="off" tabIndex={0} className="domus-scroll max-h-64 overflow-y-auto rounded-xl border border-domus-border bg-[#0b0f14] p-3 font-mono text-xs leading-6 text-[#d4e0ed]">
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
      </CardContent></Card>

      {customOpen && createPortal(
        <aside id="custom-permissions-drawer" aria-labelledby="custom-perms-title" className="domus-agent-drawer domus-motion-enter" onKeyDown={event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          closeCustom()
        }}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 ref={customHeading} tabIndex={-1} id="custom-perms-title" className="text-lg font-semibold text-domus-ink">Permissões personalizadas</h2>
                <p className="text-xs text-domus-muted">Escolha exatamente o que o agente MCP pode acessar nesta sessão.</p>
              </div>
              <Button type="button" size="icon" variant="ghost" aria-label="Fechar permissões personalizadas" onClick={closeCustom}><X className="size-4" aria-hidden="true" /></Button>
            </div>
            <div className="grid divide-y divide-domus-border">
              {([
                ['systemInfo', 'Informações do sistema'],
                ['processesRead', 'Listar processos'],
                ['processesManage', 'Encerrar/reiniciar apps'],
                ['filesRead', 'Ler pasta autorizada'],
                ['filesWrite', 'Criar/editar arquivos'],
                ['screenView', 'Ver tela e monitores'],
                ['inputControl', 'Controlar mouse e teclado'],
                ['executeCatalog', 'Catálogo administrativo e navegador isolado'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-sm">
                  <Checkbox disabled={pairing.busy} checked={customDraft[key]} onChange={e => toggle(key, e.target.checked)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={closeCustom}>Cancelar</Button>
              <Button type="button" disabled={pairing.busy} onClick={() => { closeCustom(); chooseProfile('custom', customDraft) }}>{connected ? 'Confirmar perfil' : 'Salvar escolha'}</Button>
            </div>
        </aside>,
        document.body,
      )}
    </div>
  )
}
