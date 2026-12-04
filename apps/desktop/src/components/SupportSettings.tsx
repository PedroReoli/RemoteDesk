import { useState, type FormEvent, type ReactNode } from 'react'
import { Download, Server, ShieldCheck } from 'lucide-react'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { ConfirmAction } from './ui/confirm-action'
import { Select } from './ui/select'
import { COLOR_THEMES, type ColorTheme } from '../hooks/useColorTheme'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Input } from './ui/input'
import { Label } from './ui/label'

interface SupportSettingsProps {
  apiUrl: string
  version: string
  provider: boolean
  busy: boolean
  onToggleProvider: (enabled: boolean) => void
  onCheckUpdates: () => void
  onChangeServer: (origin: string) => void
  onOpenAdvanced: () => void
  onCopyDiagnostics?: () => void
  mcpPairing?: ReactNode
  theme: ColorTheme
  onThemeChange: (theme: ColorTheme) => void
  autostart?: boolean
  onToggleAutostart?: (enabled: boolean) => void
  alwaysOnMcp?: boolean
  onToggleAlwaysOnMcp?: (enabled: boolean) => void
}

export function SupportSettings({
  apiUrl, version, provider, busy, onToggleProvider, onCheckUpdates, onChangeServer, onOpenAdvanced, onCopyDiagnostics, mcpPairing, theme, onThemeChange, autostart, onToggleAutostart, alwaysOnMcp, onToggleAlwaysOnMcp,
}: SupportSettingsProps) {
  const [draft, setDraft] = useState(apiUrl)
  const [section, setSection] = useState('settings-theme')
  const changed = draft.trim() !== apiUrl

  function submitServer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!busy && changed) event.currentTarget.querySelector<HTMLButtonElement>('#confirm-support-server')?.click()
  }

  return (
    <div className="domus-settings-layout domus-motion-enter">
      <nav aria-label="Seções de configurações" className="flex flex-wrap gap-x-4 gap-y-2 border-b border-domus-border pb-3">
        {[
          ['settings-theme', 'Aparência'],
          ['settings-use', 'Atendimento e inicialização'],
          ['settings-update', 'Atualizações'],
          ['settings-server', 'Servidor'],
          ...(onCopyDiagnostics ? [['settings-diagnostics', 'Diagnóstico']] : []),
        ].map(([id, label]) => (
          <Button key={id} type="button" variant={section === id ? 'secondary' : 'ghost'} aria-current={section === id ? 'page' : undefined} aria-controls={id} onClick={() => setSection(id)}>{label}</Button>
        ))}
      </nav>
      <Card as="section" id="settings-theme" hidden={section !== 'settings-theme'} aria-labelledby="settings-theme-title">
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle id="settings-theme-title">Aparência</CardTitle>
          <div className="flex items-center gap-2">
            <Label htmlFor="color-theme">Tema</Label>
            <Select id="color-theme" value={theme} onChange={event => {
              const selected = COLOR_THEMES.find(([value]) => value === event.target.value)
              if (selected) onThemeChange(selected[0])
            }}>
              {COLOR_THEMES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </div>
        </CardContent>
      </Card>
      <Card as="section" id="settings-use" hidden={section !== 'settings-use'} aria-labelledby="settings-use-title">
        <CardHeader>
          <CardTitle id="settings-use-title" className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-domus-accent" aria-hidden="true" />
            Modo de uso
          </CardTitle>
          <CardDescription>Quem recebe suporte não precisa entrar com conta.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Label className="flex min-h-8 w-fit items-center gap-3">
            <Checkbox checked={provider} disabled={busy} aria-describedby="provider-mode-help" onChange={event => onToggleProvider(event.target.checked)} />
            Modo prestador de suporte
          </Label>
          <p id="provider-mode-help" className="text-xs leading-5 text-domus-muted">
            {provider
              ? 'Desativar remove o acesso de prestador e solicita o encerramento do canal local.'
              : 'Ative para entrar com sua conta e atender outras pessoas.'}
          </p>
          {onToggleAutostart && (
            <Label className="flex min-h-8 w-fit items-center gap-3 pt-1">
              <Checkbox checked={!!autostart} disabled={busy} onChange={event => onToggleAutostart(event.target.checked)} />
              Iniciar junto com o Windows
            </Label>
          )}
          {onToggleAlwaysOnMcp && (
            <Label className="flex min-h-8 w-fit items-center gap-3">
              <Checkbox checked={!!alwaysOnMcp} disabled={busy} onChange={event => onToggleAlwaysOnMcp(event.target.checked)} />
              Manter servidor HTTPS do agente sempre ligado ao abrir
            </Label>
          )}
          {provider && (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onOpenAdvanced}>Abrir ferramentas de compatibilidade</Button>
          )}
        </CardContent>
      </Card>

      <Card as="section" id="settings-update" hidden={section !== 'settings-update'} aria-labelledby="settings-update-title">
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle id="settings-update-title" className="flex items-center gap-2">
              <Download className="size-4 text-domus-accent" aria-hidden="true" />
              Atualizações
            </CardTitle>
            <CardDescription>Versão instalada <Badge variant="neutral">v{version}</Badge></CardDescription>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCheckUpdates}>Verificar atualizações</Button>
        </CardContent>
      </Card>

      <Card as="section" id="settings-server" hidden={section !== 'settings-server'} aria-labelledby="settings-server-title">
        <CardHeader>
          <CardTitle id="settings-server-title" className="flex items-center gap-2">
            <Server className="size-4 text-domus-accent" aria-hidden="true" />
            Servidor de suporte
          </CardTitle>
          <CardDescription className="[overflow-wrap:anywhere]">{apiUrl}</CardDescription>
        </CardHeader>
        <CardContent>
          <details className="group">
            <summary className="w-fit cursor-pointer rounded py-1 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">
              Alterar endereço do servidor
            </summary>
            <form className="domus-motion-enter mt-3 hidden space-y-3 group-open:block" onSubmit={submitServer}>
              <Label htmlFor="support-api">Origem da API</Label>
              <Input id="support-api" type="url" autoComplete="off" spellCheck={false} value={draft} disabled={busy} required onChange={event => setDraft(event.target.value)} aria-describedby="support-api-help" />
              <p id="support-api-help" className="text-xs leading-5 text-domus-muted">Use somente um endereço fornecido pelo administrador. Aplicar a mudança encerra o acesso atual.</p>
              <div className="flex flex-wrap gap-2">
                <ConfirmAction id="confirm-support-server" disabled={busy || !changed} heading="Alterar servidor de suporte?" consequence="A sessão atual será encerrada. Você precisará preparar este computador ou entrar como prestador no novo servidor." onConfirm={() => onChangeServer(draft)}>Aplicar servidor e encerrar acesso atual</ConfirmAction>
                {changed && <Button type="button" variant="ghost" disabled={busy} onClick={() => setDraft(apiUrl)}>Descartar alteração</Button>}
              </div>
            </form>
          </details>
        </CardContent>
      </Card>
      {mcpPairing}
      {onCopyDiagnostics && <Card as="section" id="settings-diagnostics" hidden={section !== 'settings-diagnostics'} aria-labelledby="settings-diagnostics-title">
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <CardTitle id="settings-diagnostics-title">Diagnóstico da sessão</CardTitle>
            <CardDescription>Copie os eventos recentes para investigar falhas com a equipe de suporte.</CardDescription>
          </div>
          <Button type="button" variant="outline" onClick={onCopyDiagnostics}>Copiar diagnóstico</Button>
        </CardContent>
      </Card>}
    </div>
  )
}
