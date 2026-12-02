import { useEffect, useState } from 'react'
import { FolderOpen, Monitor, Pause, Play, ShieldAlert, Square, Terminal } from 'lucide-react'
import type { AgentPermissions, useMcpPairing } from '../hooks/useMcpPairing'
import { Alert } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Label } from './ui/label'

type Pairing = ReturnType<typeof useMcpPairing>

function formatRemaining(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function AgentsWorkspace({ pairing }: { pairing: Pairing }) {
  const session = pairing.agentSession
  const [draft, setDraft] = useState<AgentPermissions>({
    systemInfo: false,
    processesRead: false,
    processesManage: false,
    filesRead: false,
    filesWrite: false,
    screenView: false,
    inputControl: false,
    executeCatalog: false,
  })

  const serverPermsKey = session?.permissions ? JSON.stringify(session.permissions) : ''
  useEffect(() => {
    if (session?.permissions) {
      setDraft(session.permissions)
    }
    // Only sync when server-side granted permissions actually change, not on every 1s poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverPermsKey])

  const controlsDisabled = pairing.busy || !session?.active

  const clientLabel = session
    ? [session.client.clientName || 'Cliente MCP', session.client.subject, session.client.clientId]
        .filter(Boolean)
        .join(' · ')
    : 'Cliente MCP conectado'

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

  return (
    <div className="space-y-4">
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
                  Restante: {formatRemaining(session.remainingSeconds)}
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

          <dl className="grid gap-3 rounded-xl border border-domus-border p-3 text-xs sm:grid-cols-2">
            <div>
              <dt className="font-semibold text-domus-muted">Monitor autorizado atual</dt>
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

          {pairing.feedback && <p role="status" className="text-xs text-domus-muted">{pairing.feedback}</p>}
        </CardContent>
      </Card>

      <Card as="section" aria-labelledby="agents-perms-title">
        <CardHeader>
          <CardTitle id="agents-perms-title">Permissões locais no Windows</CardTitle>
          <CardDescription>
            O OAuth autentica o cliente. Cada capacidade abaixo exige aprovação explícita neste computador, sem precisar recadastrar o plugin no ChatGPT.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-xs">
              <Checkbox disabled={controlsDisabled} checked={draft.systemInfo} onChange={e => toggle('systemInfo', e.target.checked)} />
              <span>Informações do sistema (`remotedesk_system_info`)</span>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox disabled={controlsDisabled} checked={draft.processesRead} onChange={e => toggle('processesRead', e.target.checked)} />
              <span>Listar processos (`remotedesk_processes`)</span>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox disabled={controlsDisabled} checked={draft.processesManage} onChange={e => toggle('processesManage', e.target.checked)} />
              <span>Encerrar/reiniciar apps autorizados</span>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox disabled={controlsDisabled} checked={draft.filesRead} onChange={e => toggle('filesRead', e.target.checked)} />
              <span>Ler pasta e arquivos autorizados</span>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox disabled={controlsDisabled} checked={draft.filesWrite} onChange={e => toggle('filesWrite', e.target.checked)} />
              <span>Criar/editar arquivos (sobrescrita confirma)</span>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox disabled={controlsDisabled} checked={draft.screenView} onChange={e => toggle('screenView', e.target.checked)} />
              <span>Ver tela e listar/trocar monitores</span>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox disabled={controlsDisabled} checked={draft.inputControl} onChange={e => toggle('inputControl', e.target.checked)} />
              <span>Controlar mouse e teclado</span>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <Checkbox disabled={controlsDisabled} checked={draft.executeCatalog} onChange={e => toggle('executeCatalog', e.target.checked)} />
              <span>Operações do catálogo aprovado (`remotedesk_execute`)</span>
            </label>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <Button type="button" disabled={controlsDisabled} onClick={() => void pairing.grantAgentPermissions(draft, false)}>
              Aplicar permissões
            </Button>
            <Button type="button" variant="outline" disabled={controlsDisabled} onClick={() => void pairing.grantAgentPermissions({ ...draft, filesRead: true }, true)}>
              <FolderOpen aria-hidden="true" /> Escolher pasta autorizada…
            </Button>
          </div>

          <Alert variant="info" className="text-xs">
            <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
            <span>Fechar a janela, perder o canal ou encerrar a sessão bloqueia novas ações e libera teclas e botões pressionados.</span>
          </Alert>
        </CardContent>
      </Card>

      <Card as="section" aria-labelledby="agents-audit-title">
        <CardHeader>
          <CardTitle id="agents-audit-title" className="flex items-center gap-2">
            <Terminal className="size-4 text-domus-cyan" aria-hidden="true" /> Auditoria recente do agente
          </CardTitle>
          <CardDescription>Registra ferramenta, resultado, horário, versão e ID de correlação sem conteúdo sensível.</CardDescription>
        </CardHeader>
        <CardContent>
          {pairing.agentAudit.length === 0 ? (
            <p className="text-xs text-domus-muted">Nenhuma chamada de ferramenta registrada nesta sessão.</p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {[...pairing.agentAudit].reverse().slice(0, 20).map(entry => (
                <li key={entry.correlationId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-domus-border/70 px-2.5 py-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={entry.outcome === 'succeeded' ? 'success' : entry.outcome === 'denied' ? 'warning' : 'danger'}>
                      {entry.outcome}
                    </Badge>
                    <code>{entry.tool}</code>
                    <span className="text-domus-muted">{entry.summary}</span>
                  </div>
                  <span className="text-[11px] text-domus-muted">
                    {new Date(entry.timestampMs).toLocaleTimeString()} · {entry.correlationId}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <Label className="sr-only">Fim do painel de agentes</Label>
    </div>
  )
}
