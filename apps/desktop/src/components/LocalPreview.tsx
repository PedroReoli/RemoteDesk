import { useEffect, useState } from 'react'
import { RemoteCanvasViewer } from './RemoteCanvasViewer'
import { useRemoteViewer } from '../hooks/useRemoteViewer'
import { listMonitors, type DisplayInfo } from '../services/tauriIpc'
import { Alert } from './ui/alert'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Checkbox } from './ui/checkbox'
import { Label } from './ui/label'
import { Select } from './ui/select'

export function LocalPreview() {
  const native = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
  const [monitors, setMonitors] = useState<DisplayInfo[]>([])
  const [display, setDisplay] = useState(0)
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState('')
  const viewer = useRemoteViewer()
  useEffect(() => {
    if (!native) return
    let active = true
    void listMonitors().then((items) => {
      if (!active) return
      setMonitors(items)
      if (items[0]) setDisplay(items.find((m) => m.is_primary)?.id ?? items[0].id)
    }).catch(() => { if (active) setError('Não foi possível enumerar os monitores.') })
    return () => { active = false }
  }, [native])
  const capturing = ['connecting', 'connected', 'reconnecting'].includes(viewer.status)
  return <Card as="section" aria-labelledby="preview-title">
    <CardHeader><CardTitle id="preview-title">Diagnóstico de captura local</CardTitle><CardDescription>Exibe somente este computador. Nenhuma conexão com outra máquina é iniciada.</CardDescription></CardHeader>
    <CardContent className="space-y-4">
    <Alert role="status" variant="warning">Captura bloqueada até a autorização nativa e o consentimento verificável estarem integrados.</Alert>
    {!native && <Alert role="status" variant="warning">Abra o aplicativo Tauri para usar a captura nativa. O navegador não simula uma conexão.</Alert>}
    <Label className="block">Monitor
      <Select aria-label="Monitor" value={display} disabled={!native || capturing} onChange={(e) => setDisplay(Number(e.target.value))}>
        {monitors.map((m) => <option key={m.id} value={m.id}>{m.name} — {m.width} × {m.height}</option>)}
      </Select>
    </Label>
    <Label className="flex items-center gap-2"><Checkbox checked={consent} disabled={capturing}
      onChange={(e) => setConsent(e.target.checked)} />Autorizo capturar minha tela nesta prévia local.</Label>
    <div className="flex gap-3">
      <Button disabled onClick={() => void viewer.start(display)}>Iniciar captura local</Button>
      <Button variant="danger" disabled={!native || ['idle', 'ended'].includes(viewer.status)} onClick={() => void viewer.stop().then(() => setError('')).catch(() => setError('Falha ao parar captura. Feche o aplicativo.'))}>Parar captura</Button>
    </div>
    {(error || viewer.errorMessage) && <p role="alert">{error || viewer.errorMessage}</p>}
    <div className="h-80"><RemoteCanvasViewer currentFrame={viewer.currentFrame} status={viewer.status}
      errorMessage={viewer.errorMessage} enableIpcDispatch={false} /></div>
    </CardContent>
  </Card>
}
