import { useEffect, useState } from 'react'
import { Button } from './ui/button'

interface ReleaseNote { version: string; changes: string[] }

function isReleaseNote(value: unknown): value is ReleaseNote {
  if (!value || typeof value !== 'object') return false
  const note = value as Partial<ReleaseNote>
  return typeof note.version === 'string' && /^\d+\.\d+\.\d+$/.test(note.version)
    && Array.isArray(note.changes) && note.changes.every(change => typeof change === 'string')
}

export function ReleaseNotes({ apiUrl }: { apiUrl: string }) {
  const [revision, retry] = useState(0)
  const [notes, setNotes] = useState<ReleaseNote[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const request = new AbortController()
    void fetch(`${apiUrl}/download/info`, { signal: request.signal, credentials: 'omit', redirect: 'error' })
      .then(async response => {
        if (!response.ok) throw new Error('Metadados indisponíveis')
        const { changelog } = await response.json() as { changelog?: ReleaseNote[] }
        if (!request.signal.aborted) {
          setNotes(Array.isArray(changelog) ? changelog.filter(isReleaseNote).slice(0, 3) : [])
          setFailed(false)
        }
      }).catch(() => { if (!request.signal.aborted) setFailed(true) })
    return () => request.abort()
  }, [apiUrl, revision])

  return <div className="border-t border-domus-border pt-4">
    <h3 className="text-base font-semibold">O que mudou</h3>
    {failed ? <div className="mt-2 flex flex-wrap items-center gap-3">
      <p role="status">Não foi possível carregar as notas.</p>
      <Button size="sm" variant="outline" onClick={() => { setFailed(false); retry(value => value + 1) }}>Tentar novamente</Button>
    </div> : !notes ? <p role="status" className="mt-2 text-domus-muted">Carregando notas de versão…</p>
      : notes.length === 0 ? <p className="mt-2 text-sm text-domus-muted">Nenhuma nota publicada para esta versão.</p>
      : <ol className="mt-2 divide-y divide-domus-border">
        {notes.map(note => <li key={note.version} className="py-3">
          <h4 className="font-semibold">Versão {note.version}</h4>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-domus-muted">
            {note.changes.map(change => <li key={change}>{change}</li>)}
          </ul>
        </li>)}
      </ol>}
  </div>
}
