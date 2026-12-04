import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Copy } from 'lucide-react'
import { Button } from './ui/button'

interface DiagnosticEvent {
  correlationId: string
  timestampMs: number
  appVersion: string
  tool: string
  stage: 'capture' | 'windowsInput' | 'tool'
  code: string
  authorizationMs: number
  executionMs: number
}

interface DiagnosticReport {
  appVersion: string
  sessionActive: boolean
  controlPaused: boolean
  approvedMonitorCount: number
  events: DiagnosticEvent[]
}

const stageLabels = { capture: 'Captura', windowsInput: 'Entrada no Windows', tool: 'Ferramenta MCP' }

function timings(report: DiagnosticReport) {
  const events = report.events.filter(event => event.appVersion === report.appVersion)
  const measures = [
    { name: 'Autorização da chamada', samples: events.map(event => event.authorizationMs) },
    ...Object.entries(stageLabels).map(([stage, name]) => ({
      name, samples: events.filter(event => event.stage === stage && event.code === 'OK').map(event => event.executionMs),
    })),
  ]
  return measures.filter(({ samples }) => samples.length > 0).map(({ name, samples }) => {
    const ordered = [...samples].sort((a, b) => a - b)
    const percentile = (p: number) => ordered[Math.ceil(p * ordered.length) - 1]
    return { name, count: ordered.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) }
  })
}

export function AgentDiagnostics({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
  const [report, setReport] = useState<DiagnosticReport | null>(null)
  const [feedback, setFeedback] = useState('')
  const [loading, setLoading] = useState(false)

  const load = useCallback(async (copy: boolean) => {
    setLoading(true)
    setFeedback('')
    try {
      const snapshot = await invoke<DiagnosticReport>('mcp_agent_diagnostics')
      setReport(snapshot)
      if (copy) {
        await navigator.clipboard.writeText(JSON.stringify({ ...snapshot, timings: timings(snapshot) }, null, 2))
        setFeedback('Diagnóstico copiado.')
      }
    } catch {
      setFeedback(copy ? 'Não foi possível copiar o diagnóstico.' : 'Não foi possível carregar o diagnóstico.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { if (initiallyOpen) void load(false) }, [initiallyOpen, load])

  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => void load(true)}><Copy aria-hidden="true" /> Copiar diagnóstico</Button>
      {feedback && <p role="status" className="text-xs text-domus-muted">{feedback}</p>}
    </div>
    <details open={initiallyOpen || undefined} className="rounded-lg border border-domus-border p-3" onToggle={event => {
      if (!initiallyOpen && event.currentTarget.open && !report && !loading) void load(false)
    }}>
      <summary className="cursor-pointer text-sm font-medium">Histórico local e tempos de resposta</summary>
      <div className="mt-3 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-domus-muted">Até 200 eventos dos últimos sete dias. Os tempos são medidos no app.</p>
          <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => void load(false)}>Atualizar</Button>
        </div>
        {report && (
        <>
          <p>Agente {report.sessionActive ? 'conectado' : 'inativo'} · {report.approvedMonitorCount} monitores autorizados{report.controlPaused ? ' · Controle pausado' : ''}</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {timings(report).map(item => <li className="rounded border border-domus-border px-2 py-1" key={item.name}>
              {item.name} · p50 {item.p50Ms} ms · p95 {item.p95Ms} ms · {item.count} chamadas
            </li>)}
          </ul>
          {report.events.length === 0
            ? <p className="text-domus-muted">Nenhuma chamada MCP registrada.</p>
            : <ul className="max-h-52 space-y-1 overflow-y-auto font-mono">
              {report.events.slice(-12).reverse().map(event => <li className="break-words" key={event.correlationId}>
                {event.appVersion} · {event.tool} · {event.code} · {event.executionMs} ms · {event.correlationId}
              </li>)}
            </ul>}
        </>
        )}
      </div>
    </details>
  </div>
}
