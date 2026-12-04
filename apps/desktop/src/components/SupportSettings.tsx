import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Check, Download, ShieldCheck } from 'lucide-react'
import { hasNativeAgent } from '../services/agentPairing'
import { AgentDiagnostics } from './AgentDiagnostics'
import { ReleaseNotes } from './ReleaseNotes'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { COLOR_THEMES, type ColorTheme } from '../hooks/useColorTheme'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Label } from './ui/label'

const sections = [
  ['theme', 'Aparência'],
  ['use', 'Atendimento e inicialização'],
  ['update', 'Atualizações'],
  ['diagnostics', 'Diagnóstico'],
] as const

export type StartPage = 'receive' | 'agents' | 'history'

interface SupportSettingsProps {
  apiUrl: string
  version: string
  provider: boolean
  busy: boolean
  onToggleProvider: (enabled: boolean) => void
  onCheckUpdates: () => void
  onOpenAdvanced: () => void
  onCopyDiagnostics: () => void
  eventCount: number
  theme: ColorTheme
  onThemeChange: (theme: ColorTheme) => void
  fullWidth: boolean
  onWidthChange: (enabled: boolean) => void
  animateViews: boolean
  onAnimateViews: (enabled: boolean) => void
  startPage: StartPage
  onStartPage: (page: StartPage) => void
  alwaysOnMcp: boolean
  onToggleAlwaysOnMcp: (enabled: boolean) => void
}

export function SupportSettings(props: SupportSettingsProps) {
  const [section, setSection] = useState<typeof sections[number][0]>('theme')
  const { apiUrl, version, provider, busy, theme, alwaysOnMcp } = props
  return (
    <div className="domus-settings-layout domus-motion-enter">
      <nav aria-label="Seções de configurações" className="flex flex-wrap gap-2 border-b border-domus-border pb-3">
        {sections.map(([id, label]) => (
          <Button key={id} type="button" variant={section === id ? 'secondary' : 'ghost'} aria-current={section === id ? 'page' : undefined} aria-controls="settings-panel" onClick={() => setSection(id)}>{label}</Button>
        ))}
      </nav>
      <Card as="section" key={section} id="settings-panel" className="domus-motion-enter shadow-none" aria-labelledby="settings-panel-title">
        {section === 'theme' && <>
          <CardHeader><CardTitle id="settings-panel-title" className="text-lg">Aparência</CardTitle><CardDescription>Escolha o tema e como o conteúdo ocupa a janela.</CardDescription></CardHeader>
          <CardContent className="space-y-5">
            <div className="domus-theme-grid" role="group" aria-label="Tema do RemoteDesk">
              {COLOR_THEMES.map(([value, label]) => (
                <Button key={value} type="button" variant="outline" className="domus-theme-option" aria-pressed={theme === value} onClick={() => props.onThemeChange(value)}>
                  <span className="domus-theme-preview" data-preview-theme={value} aria-hidden="true">
                    <span /><span><i /><i /><i /><b /></span>
                  </span>
                  <span className="flex w-full items-center justify-between gap-2 px-3 py-2">{label}{theme === value && <Check aria-hidden="true" />}</span>
                </Button>
              ))}
            </div>
            <div className="space-y-3 border-t border-domus-border pt-4">
              <Label className="flex items-center gap-3"><Checkbox checked={props.fullWidth} onChange={event => props.onWidthChange(event.target.checked)} /> Usar toda a largura da janela</Label>
              <Label className="flex items-center gap-3"><Checkbox checked={props.animateViews} onChange={event => props.onAnimateViews(event.target.checked)} /> Animar a abertura das telas</Label>
            </div>
          </CardContent>
        </>}
        {section === 'use' && <>
          <CardHeader><CardTitle id="settings-panel-title" className="flex items-center gap-2 text-lg"><ShieldCheck className="size-4" aria-hidden="true" /> Modo de uso</CardTitle><CardDescription>Quem recebe ajuda pode usar um código de convite sem entrar com conta.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <Label className="flex items-center gap-3"><Checkbox checked={provider} disabled={busy} aria-describedby="provider-mode-help" onChange={event => props.onToggleProvider(event.target.checked)} /> Modo prestador de suporte</Label>
            <p id="provider-mode-help" className="text-xs text-domus-muted">{provider ? 'Desativar encerra o atendimento local e sai da conta de prestador.' : 'Ative para entrar com sua conta e atender outras pessoas.'}</p>
            <WindowsAutostart disabled={busy} />
            <Label className="flex items-center gap-3"><Checkbox checked={alwaysOnMcp} disabled={busy} onChange={event => props.onToggleAlwaysOnMcp(event.target.checked)} /> Iniciar servidor MCP ao abrir o RemoteDesk</Label>
            <fieldset className="flex flex-wrap gap-2 border-t border-domus-border pt-2">
              <legend className="text-sm font-semibold">Tela ao abrir o RemoteDesk</legend>
              {([['receive', 'Conexão'], ['agents', 'Agentes'], ['history', 'Histórico']] as const).map(([page, label]) =>
                <Button key={page} size="sm" variant={props.startPage === page ? 'secondary' : 'outline'} aria-pressed={props.startPage === page} onClick={() => props.onStartPage(page)}>{label}</Button>,
              )}
            </fieldset>
            {provider && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={props.onOpenAdvanced}>Abrir ferramentas de compatibilidade</Button>}
          </CardContent>
        </>}
        {section === 'update' && <>
          <CardHeader>
            <CardTitle id="settings-panel-title" className="flex items-center gap-2 text-lg"><Download className="size-4" aria-hidden="true" /> Atualizações</CardTitle>
            <CardDescription>Versão instalada <Badge variant="neutral">v{version}</Badge></CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button type="button" variant="outline" disabled={busy} onClick={props.onCheckUpdates}>Verificar atualizações</Button>
            <ReleaseNotes apiUrl={apiUrl} />
          </CardContent>
        </>}
        {section === 'diagnostics' && <>
          <CardHeader>
            <CardTitle id="settings-panel-title" className="text-lg">Diagnóstico da sessão</CardTitle>
            <CardDescription>{props.eventCount} eventos locais nesta execução do RemoteDesk.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button type="button" variant="outline" onClick={props.onCopyDiagnostics}>Copiar relatório da sessão</Button>
            {hasNativeAgent() && <AgentDiagnostics initiallyOpen />}
          </CardContent>
        </>}
      </Card>
    </div>
  )
}

function WindowsAutostart({ disabled }: { disabled: boolean }) {
  const native = hasNativeAgent()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!native) return
    let active = true
    void invoke<boolean>('get_windows_autostart')
      .then(value => { if (active) setEnabled(value === true) })
      .catch(() => { if (active) setError('Não foi possível consultar a inicialização do Windows.') })
    return () => { active = false }
  }, [native])

  async function change(value: boolean) {
    setSaving(true)
    setError('')
    try {
      setEnabled(await invoke<boolean>('set_windows_autostart', { enabled: value }))
    } catch {
      setError('Não foi possível alterar a inicialização do Windows.')
    } finally {
      setSaving(false)
    }
  }

  return <div aria-busy={native && (saving || enabled === null && !error)}>
    <Label className="flex items-center gap-3">
      <Checkbox checked={enabled === true} disabled={disabled || !native || enabled === null || saving}
        onChange={event => void change(event.target.checked)} />
      Iniciar junto com o Windows
    </Label>
    {error && <p className="mt-1 text-xs text-domus-muted" role="status">{error}</p>}
  </div>
}
