import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { useColorTheme } from '../hooks/useColorTheme'
import { Button } from './ui/button'

interface ConsentPromptData {
  id: string
  title: string
  summary: string
  details: string
}

export function ConsentPromptWindow({ id }: { id: string }) {
  useColorTheme()
  const [prompt, setPrompt] = useState<ConsentPromptData | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    void invoke<ConsentPromptData | null>('get_consent_prompt', { id })
      .then(data => { setPrompt(data); if (!data) setUnavailable(true) })
      .catch(() => setUnavailable(true))
  }, [id])

  const decide = async (approved: boolean) => {
    if (submitting) return
    setSubmitting(true)
    try {
      await invoke('resolve_consent_prompt', { id, approved })
    } catch {
      window.close()
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        void decide(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  return (
    <main className="flex min-h-screen flex-col justify-between bg-domus-bg p-5 text-domus-ink">
      <div className="space-y-3">
        <header className="flex items-center gap-2.5 border-b border-domus-border pb-3">
          <ShieldAlert className="size-5 shrink-0 text-domus-warning" aria-hidden="true" />
          <h1 className="text-sm font-bold leading-tight">{prompt?.title ?? 'Autorização do Domus RemoteDesk'}</h1>
        </header>
        <p role="status" className="text-sm leading-6 text-domus-ink">{prompt?.summary ?? (unavailable ? 'Esta solicitação ficou indisponível. Feche a janela e tente novamente em Agentes.' : 'Carregando detalhes da solicitação…')}</p>
        {prompt?.details && (
          <pre className="domus-scroll max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-domus-border bg-domus-surface p-3 font-mono text-[11px] leading-5 text-domus-muted">
            {prompt.details}
          </pre>
        )}
      </div>

      <footer className="flex items-center justify-end gap-2 border-t border-domus-border pt-3">
        <Button type="button" variant="outline" autoFocus disabled={submitting} onClick={() => void decide(false)}>
          <X className="size-3.5" aria-hidden="true" /> Recusar
        </Button>
        <Button type="button" disabled={submitting || !prompt} onClick={() => void decide(true)}>
          <ShieldCheck className="size-3.5" aria-hidden="true" /> Autorizar
        </Button>
      </footer>
    </main>
  )
}
