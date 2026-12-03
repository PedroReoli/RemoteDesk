import { Eye, Keyboard, Shield } from 'lucide-react'
import type { AuraSettings } from '../hooks/useMcpPairing'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Button } from './ui/button'

interface Props {
  settings: AuraSettings
  busy: boolean
  onChange: (next: AuraSettings) => void
}

const COLOR_PRESETS = [
  { hex: '#38BDF8', label: 'Azul DOMUS' },
  { hex: '#22D3EE', label: 'Ciano' },
  { hex: '#6366F1', label: 'Índigo' },
  { hex: '#10B981', label: 'Esmeralda' },
]

export function AuraSettingsCard({ settings, busy, onChange }: Props) {
  const patch = (partial: Partial<AuraSettings>) => onChange({ ...settings, ...partial })

  return (
    <Card as="section" aria-labelledby="aura-settings-title">
      <CardHeader>
        <CardTitle id="aura-settings-title" className="flex items-center gap-2">
          <Eye className="size-4 text-domus-cyan" aria-hidden="true" />
          DOMUS Computer Use Aura & Controle Humano
        </CardTitle>
        <CardDescription>
          Borda luminosa nativa sobre monitores controlados pela IA, barra de controle, indicador de cursor e atalhos de emergência.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-xs">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-domus-border p-2.5">
            <Checkbox checked={settings.enabled} disabled={busy} onChange={e => patch({ enabled: e.target.checked })} />
            <div>
              <p className="font-semibold text-domus-ink">Exibir Aura nos monitores</p>
              <p className="text-[11px] text-domus-muted">Camada transparente click-through excluída das capturas da IA.</p>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-domus-border p-2.5">
            <Checkbox checked={settings.humanPriorityMode} disabled={busy} onChange={e => patch({ humanPriorityMode: e.target.checked })} />
            <div>
              <p className="font-semibold text-domus-ink">Human Priority Mode</p>
              <p className="text-[11px] text-domus-muted">Pausa automaticamente o agente se você mover o mouse ou digitar.</p>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-domus-border p-2.5">
            <Checkbox checked={settings.cursorIndicator} disabled={busy} onChange={e => patch({ cursorIndicator: e.target.checked })} />
            <div>
              <p className="font-semibold text-domus-ink">Indicador visual do cursor</p>
              <p className="text-[11px] text-domus-muted">Mostra um pulso luminoso nos cliques, arrastes e rolagens da IA.</p>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-domus-border p-2.5">
            <Checkbox checked={settings.simpleHotkeysEnabled} disabled={busy} onChange={e => patch({ simpleHotkeysEnabled: e.target.checked })} />
            <div>
              <p className="flex items-center gap-1 font-semibold text-domus-ink">
                <Keyboard className="size-3.5" aria-hidden="true" /> Atalhos simples (Espaço / ESC)
              </p>
              <p className="text-[11px] text-domus-muted">Opcional. Ctrl+Alt+Espaço e Ctrl+Alt+Esc ficam sempre ativos.</p>
            </div>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-domus-muted">Cor ativa:</span>
          {COLOR_PRESETS.map(c => (
            <Button
              key={c.hex}
              type="button"
              size="sm"
              variant={settings.colorHex === c.hex ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => patch({ colorHex: c.hex })}
            >
              <span className="size-2.5 rounded-full" style={{ backgroundColor: c.hex }} aria-hidden="true" />
              {c.label}
            </Button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1">
            <span className="font-semibold text-domus-muted">Espessura ({settings.thicknessPx}px)</span>
            <input
              type="range"
              min={2}
              max={16}
              value={settings.thicknessPx}
              disabled={busy}
              onChange={e => patch({ thicknessPx: Number(e.target.value) })}
              className="w-full accent-domus-accent"
            />
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-domus-muted">Opacidade ({Math.round(settings.opacity * 100)}%)</span>
            <input
              type="range"
              min={20}
              max={100}
              value={Math.round(settings.opacity * 100)}
              disabled={busy}
              onChange={e => patch({ opacity: Number(e.target.value) / 100 })}
              className="w-full accent-domus-accent"
            />
          </label>
          <div className="flex items-end gap-2">
            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox checked={settings.animation} disabled={busy} onChange={e => patch({ animation: e.target.checked })} />
              <span>Animação suave</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox checked={settings.showControlBar} disabled={busy} onChange={e => patch({ showControlBar: e.target.checked })} />
              <span>Barra</span>
            </label>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-domus-border/70 bg-domus-surface/40 px-3 py-2 text-[11px] text-domus-muted">
          <Shield className="size-3.5 shrink-0 text-domus-cyan" aria-hidden="true" />
          <span>Emergência local garantida mesmo sem foco ou se o servidor travar: <strong>Ctrl+Alt+Espaço</strong> (pausar) e <strong>Ctrl+Alt+Esc</strong> (encerrar).</span>
        </div>
      </CardContent>
    </Card>
  )
}
