import { useState, useEffect } from 'react'
import { ArrowDownCircle, X, ExternalLink } from 'lucide-react'
import { Button } from './ui/button'
import { Badge } from './ui/badge'
import { Alert } from './ui/alert'
import { checkAppUpdate, installAppUpdate, type UpdateCheckResult } from '../services/updateService'

interface UpdateNotificationProps {
  apiUrl: string
  currentVersion: string
  manualTrigger?: number
  showManualFeedback?: boolean
  onStatusChange?: (hasUpdate: boolean) => void
}

export function UpdateNotification({
  apiUrl,
  currentVersion,
  manualTrigger = 0,
  showManualFeedback = false,
  onStatusChange,
}: UpdateNotificationProps) {
  const checkKey = JSON.stringify([apiUrl, currentVersion, manualTrigger])
  const [result, setResult] = useState<{ key: string; info: UpdateCheckResult | null } | null>(null)
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState('')
  const updateInfo = result?.key === checkKey ? result.info : undefined

  useEffect(() => {
    let active = true
    const check = async () => {
      try {
        const info = await checkAppUpdate(apiUrl, currentVersion)
        if (active) {
          setResult({ key: checkKey, info })
          if (info.updateAvailable) {
            onStatusChange?.(true)
          }
        }
      } catch {
        if (active) setResult({ key: checkKey, info: null })
      }
    }

    if (import.meta.env.VITEST || manualTrigger > 0) {
      void check()
      return () => { active = false }
    }
    const timer = window.setTimeout(() => { void check() }, 1500)
    return () => { active = false; window.clearTimeout(timer) }
  }, [apiUrl, checkKey, currentVersion, manualTrigger, onStatusChange])

  if (!updateInfo?.updateAvailable || dismissedKey === checkKey) {
    if (!showManualFeedback || manualTrigger === 0 || dismissedKey === checkKey) return null
    if (updateInfo === null) {
      return <Alert role="alert" variant="warning" className="domus-motion-enter">Não foi possível verificar atualizações. Confira a conexão e tente novamente.</Alert>
    }
    return (
      <Alert role="status" aria-busy={updateInfo === undefined} className="domus-motion-enter">
        {updateInfo === undefined ? 'Verificando atualizações…' : 'O servidor não informou uma versão mais recente disponível.'}
      </Alert>
    )
  }

  const sizeMb = updateInfo.size ? (updateInfo.size / (1024 * 1024)).toFixed(1) : null
  const version = updateInfo.latestVersion

  async function install() {
    setInstallError('')
    setInstalling(true)
    try {
      await installAppUpdate(version)
    } catch (error) {
      setInstallError(typeof error === 'string' ? error : 'Não foi possível instalar a atualização.')
    } finally {
      setInstalling(false)
    }
  }

  return (
    <div
      role="region"
      aria-label="Aviso de atualização"
      className="domus-motion-enter relative overflow-hidden rounded-xl border border-domus-accent/40 bg-domus-surface p-4 shadow-sm"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-domus-accent/15 text-domus-accent">
            <ArrowDownCircle className="size-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-domus-ink">Nova versão disponível</span>
              <Badge variant="info">v{updateInfo.latestVersion}</Badge>
              {sizeMb && <span className="text-xs text-domus-muted">({sizeMb} MB)</span>}
            </div>
            <p className="mt-0.5 text-xs text-domus-muted">
              Você está na versão <strong>v{currentVersion}</strong>. {updateInfo.canInstall
                ? 'A atualização é verificada antes da instalação.'
                : 'Antes de executar o instalador, confira o publicador e o SHA-256.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {updateInfo.canInstall && <Button type="button" size="sm" disabled={installing} onClick={() => void install()}>
            <ArrowDownCircle aria-hidden="true" />
            {installing ? 'Atualizando…' : 'Atualizar agora'}
          </Button>}
          <Button asChild size="sm" variant={updateInfo.canInstall ? 'outline' : 'default'}>
            <a href={updateInfo.downloadUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="size-3" aria-hidden="true" />
              Baixar instalador
            </a>
          </Button>

          <button
            type="button"
            disabled={installing}
            onClick={() => setDismissedKey(checkKey)}
            aria-label="Lembrar mais tarde"
            title="Lembrar mais tarde"
            className="rounded p-1 text-domus-muted hover:bg-domus-border/50 hover:text-domus-ink"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {installing && <p role="status" className="mt-2 text-xs text-domus-muted">Confirme na janela do Windows. O app fará o download e verificará o instalador.</p>}
      {installError && <p role="alert" className="mt-2 text-xs text-domus-ink">{installError}</p>}
      {updateInfo.sha256 && (
        <details className="mt-3 text-xs">
          <summary className="w-fit cursor-pointer rounded text-domus-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">Conferir SHA-256</summary>
          <code className="mt-2 block break-all">{updateInfo.sha256}</code>
        </details>
      )}
    </div>
  )
}
