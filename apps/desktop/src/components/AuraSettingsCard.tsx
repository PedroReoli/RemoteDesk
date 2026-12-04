import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Eye, Keyboard, Play, Shield, Square } from 'lucide-react'
import type { AuraSettings } from '../hooks/useMcpPairing'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'
import { Badge } from './ui/badge'
import { Select } from './ui/select'

interface Props {
  settings: AuraSettings
  busy: boolean
  onChange: (next: AuraSettings) => void
}

type HotkeyStatus = { pause: boolean; stop: boolean }

const COLOR_PRESETS = [
  { hex: '#38BDF8', label: 'Azul DOMUS' },
  { hex: '#22D3EE', label: 'Ciano' },
  { hex: '#6366F1', label: 'Índigo' },
  { hex: '#10B981', label: 'Esmeralda' },
]

const PRIORITY_MODES = [
  { id: 'human_priority', label: 'Prioridade humana', desc: 'Atividade local pode pausar a operação do agente.' },
  { id: 'shared', label: 'Controle compartilhado', desc: 'Use os controles de pausa e encerramento para interromper a operação.' },
] as const

const POSITIONS = [
  { id: 'top-center', label: 'Superior central' },
  { id: 'top-right', label: 'Superior direito' },
  { id: 'bottom-center', label: 'Inferior central' },
  { id: 'bottom-right', label: 'Inferior direito' },
] as const

export function AuraSettingsCard({ settings, busy, onChange }: Props) {
  const [demoState, setDemoState] = useState<'active' | 'paused' | 'off'>('off')
  const [hotkeys, setHotkeys] = useState<HotkeyStatus | null>(null)
  useEffect(() => {
    let mounted = true
    void invoke<HotkeyStatus | null>('mcp_agent_hotkey_status').then(status => {
      if (mounted) setHotkeys(status)
    }).catch(() => {})
    return () => { mounted = false }
  }, [])
  const patch = (partial: Partial<AuraSettings>) => onChange({ ...settings, ...partial })

  const demoColor = demoState === 'paused' ? '#FACC15' : settings.colorHex

  return (
    <div className="domus-aura-layout text-sm">
      <div>
        <h2 className="text-lg font-semibold">Aura e atalhos</h2>
        <p className="mt-1 text-sm text-domus-muted">Ajuste os sinais na tela e a prioridade do controle local.</p>
      </div>
      <div className="domus-aura-controls">
      <fieldset className="domus-aura-section grid divide-y divide-domus-border">
        <legend className="mb-1 font-semibold">Indicadores na tela</legend>
        <label className="flex cursor-pointer items-start gap-3 px-3 py-2">
          <Checkbox checked={settings.enabled} disabled={busy} onChange={e => patch({ enabled: e.target.checked })} />
          <div>
            <p className="font-semibold text-domus-ink">Realçar monitores compartilhados</p>
            <p className="text-xs text-domus-muted">A borda indica o estado do controle e deixa os cliques passarem.</p>
          </div>
        </label>

        <label className="flex cursor-pointer items-start gap-3 px-3 py-2">
          <Checkbox checked={settings.cursorIndicator} disabled={busy} onChange={e => patch({ cursorIndicator: e.target.checked })} />
          <div>
            <p className="font-semibold text-domus-ink">Indicador visual do cursor</p>
            <p className="text-[11px] text-domus-muted">Pulso luminoso nos cliques e rolagens da IA.</p>
          </div>
        </label>

        <label className="flex cursor-pointer items-start gap-3 px-3 py-2">
          <Checkbox checked={settings.showControlBar} disabled={busy} onChange={e => patch({ showControlBar: e.target.checked })} />
          <div>
            <p className="font-semibold text-domus-ink">Mostrar atividade sobre a tela</p>
            <p className="text-[11px] text-domus-muted">Exibe a atividade do agente e muda de lado quando o ponteiro se aproxima.</p>
          </div>
        </label>
      </fieldset>

      <div className="space-y-1.5">
        <span className="font-semibold text-domus-muted">Controle humano</span>
        <div className="grid gap-2 sm:grid-cols-2">
          {PRIORITY_MODES.map(m => (
            <Button
              key={m.id}
              type="button"
              size="sm"
              aria-pressed={m.id === 'human_priority' ? settings.humanPriorityMode : !settings.humanPriorityMode}
              variant={(m.id === 'human_priority') === settings.humanPriorityMode ? 'secondary' : 'outline'}
              disabled={busy}
              className="h-auto w-full min-w-0 flex-col items-start gap-0.5 whitespace-normal p-2.5 text-left"
              onClick={() => patch({ priorityPolicy: m.id, humanPriorityMode: m.id === 'human_priority' })}
            >
              <span className="font-semibold">{m.label}</span>
              <span className="text-xs font-normal opacity-80">{m.desc}</span>
            </Button>
          ))}
        </div>
      </div>

      <details className="domus-aura-section space-y-3 p-3">
      <summary className="cursor-pointer font-semibold">Ajustes da aparência</summary>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-domus-muted">Cor</span>
        {COLOR_PRESETS.map(c => (
          <Button key={c.hex} type="button" size="sm" variant={settings.colorHex === c.hex ? 'secondary' : 'outline'} aria-pressed={settings.colorHex === c.hex} disabled={busy} onClick={() => patch({ colorHex: c.hex })}>
            <span className="size-2.5 rounded-full" style={{ backgroundColor: c.hex }} aria-hidden="true" />
            {c.label}
          </Button>
        ))}
      </div>

      <label className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-domus-muted">Posição do aviso</span>
        <Select value={settings.barPosition} disabled={busy} onChange={event => {
          const position = POSITIONS.find(candidate => candidate.id === event.target.value)
          if (position) patch({ barPosition: position.id })
        }}>
          {POSITIONS.map(position => <option key={position.id} value={position.id}>{position.label}</option>)}
        </Select>
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="font-semibold text-domus-muted">Espessura ({settings.thicknessPx}px)</span>
          <input type="range" min={2} max={16} value={settings.thicknessPx} disabled={busy} onChange={e => patch({ thicknessPx: Number(e.target.value) })} className="w-full accent-domus-accent" />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-domus-muted">Opacidade ({Math.round(settings.opacity * 100)}%)</span>
          <input type="range" min={20} max={100} value={Math.round(settings.opacity * 100)} disabled={busy} onChange={e => patch({ opacity: Number(e.target.value) / 100 })} className="w-full accent-domus-accent" />
        </label>
        <div className="sm:col-span-2">
          <label className="flex cursor-pointer items-center gap-2">
            <Checkbox checked={settings.animation} disabled={busy} onChange={e => patch({ animation: e.target.checked })} />
            <span>Animar indicador do cursor</span>
          </label>
        </div>
      </div>
      </details>
      </div>

      <div className="domus-aura-preview">
      <div className="space-y-3 rounded-lg border border-domus-border bg-domus-bg/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye className="size-3.5 text-domus-cyan" aria-hidden="true" />
            <span className="font-semibold text-domus-ink">Prévia visual da Aura</span>
            <Badge variant="neutral">Somente demonstração</Badge>
          </div>
          <div className="flex gap-1.5">
            <Button type="button" size="sm" variant={demoState === 'active' ? 'default' : 'outline'} onClick={() => setDemoState(demoState === 'active' ? 'paused' : 'active')}>
              <Play aria-hidden="true" /> {demoState === 'active' ? 'Pausar demo' : 'Testar demonstração'}
            </Button>
            {demoState !== 'off' && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setDemoState('off')}>
                <Square aria-hidden="true" /> Encerrar demo
              </Button>
            )}
          </div>
        </div>
        <div
          className="relative min-h-24 w-full overflow-hidden rounded-md bg-[#080d17]"
          style={{
            boxShadow: demoState !== 'off' && settings.enabled ? `inset 0 0 0 ${Math.min(settings.thicknessPx, 8)}px ${demoColor}` : undefined,
            opacity: demoState !== 'off' ? settings.opacity : 0.75,
          }}
        >
          {demoState !== 'off' && settings.showControlBar && (
            <div
              className={`absolute rounded-full border border-sky-400/50 bg-[#0a101d]/95 px-3 py-1 text-[10px] text-slate-100 shadow ${
                settings.barPosition === 'top-right'
                  ? 'right-3 top-2'
                  : settings.barPosition === 'bottom-center'
                    ? 'bottom-2 left-1/2 -translate-x-1/2'
                    : settings.barPosition === 'bottom-right'
                      ? 'bottom-2 right-3'
                      : 'left-1/2 top-2 -translate-x-1/2'
              }`}
            >
              {demoState === 'paused' ? 'Controle pausado' : 'Controle ativo'}
            </div>
          )}
        </div>
        <p className="text-xs text-domus-muted"><Shield className="mr-1 inline size-3" aria-hidden="true" /> A demonstração não concede permissões.</p>
      </div>
      <div className="rounded-lg border border-domus-border p-3">
        <h3 className="flex items-center gap-2 font-semibold"><Keyboard className="size-4" aria-hidden="true" /> Atalhos de emergência</h3>
        <ul className="mt-2 space-y-2 text-sm text-domus-muted">
          <li><kbd>Ctrl+Alt+Espaço</kbd> · Pausar ou retomar {hotkeys?.pause === false && '· Indisponível'}</li>
          <li><kbd>Ctrl+Alt+Esc</kbd> · Encerrar {hotkeys?.stop === false && '· Indisponível'}</li>
        </ul>
        {(!hotkeys || !hotkeys.pause || !hotkeys.stop) && <p className="mt-2 text-xs text-domus-muted">Também é possível pausar ou encerrar no topo da tela Agentes.</p>}
      </div>
      </div>
    </div>
  )
}
