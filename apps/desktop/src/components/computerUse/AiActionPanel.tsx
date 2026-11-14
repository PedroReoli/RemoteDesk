import React, { useState } from 'react'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Label } from '../ui/label'

export interface AiActionPanelProps {
  deviceId: string
  onDispatch: (command: string, args: Record<string, unknown>) => Promise<unknown>
  status: string
}

const PRESET_ACTIONS: Array<{ id: string; label: string; command: string; args: Record<string, unknown> }> = [
  { id: 'click-center', label: 'Clique central', command: 'click', args: { x_norm: 0.5, y_norm: 0.5, button: 'left' } },
  { id: 'double-click', label: 'Duplo clique', command: 'double_click', args: { x_norm: 0.5, y_norm: 0.5 } },
  { id: 'screenshot', label: 'Capturar tela', command: 'screenshot', args: {} },
  { id: 'refresh-state', label: 'Ler estado', command: 'state', args: {} },
]

export function AiActionPanel({ deviceId, onDispatch, status }: AiActionPanelProps) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [lastResult, setLastResult] = useState<string | null>(null)

  const run = async (command: string, args: Record<string, unknown>) => {
    setBusy(true)
    try {
      const res = await onDispatch(command, args)
      setLastResult(res ? `Comando ${command} enviado.` : 'Sem resposta do bridge.')
    } finally {
      setBusy(false)
    }
  }

  const handleType = (e: React.FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    void run('type', { text })
    setText('')
  }

  return (
    <aside
      aria-label="Painel de ações de IA (computer-use)"
      data-testid="computer-use-ai-panel"
      className="flex w-full flex-col gap-3 rounded-xl border border-domus-border bg-domus-surface p-4 lg:w-80"
    >
      <header className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-domus-ink">Ações de IA</h2>
        <span role="status" data-testid="ai-panel-status" className="text-[11px] text-domus-muted">
          {status} • {deviceId || 'sem dispositivo'}
        </span>
      </header>

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Ações rápidas">
        {PRESET_ACTIONS.map((a) => (
          <Button
            key={a.id}
            type="button"
            variant="secondary"
            size="sm"
            data-testid={`ai-action-${a.id}`}
            disabled={busy || !deviceId.trim()}
            onClick={() => void run(a.command, a.args)}
          >
            {a.label}
          </Button>
        ))}
      </div>

      <form onSubmit={handleType} className="flex gap-2">
        <Label htmlFor="ai-type-input" className="sr-only">
          Texto para digitar no remoto
        </Label>
        <Input
          id="ai-type-input"
          data-testid="ai-type-input"
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Digitar no remoto…"
          className="min-w-0 flex-1 text-xs"
        />
        <Button
          type="submit"
          size="sm"
          data-testid="ai-type-send"
          disabled={busy || !text.trim() || !deviceId.trim()}
        >
          Enviar
        </Button>
      </form>

      <div role="status" aria-live="polite" data-testid="ai-last-result" className="min-h-4 text-[11px] text-domus-muted">
        {lastResult ?? 'Nenhuma ação executada ainda.'}
      </div>
    </aside>
  )
}
