import { useState, useEffect } from 'react'
import { ArrowDownCircle, RefreshCw, X, ExternalLink, ShieldCheck } from 'lucide-react'
import { Button } from './ui/button'
import { Badge } from './ui/badge'
import { checkAppUpdate, installAppUpdate, type UpdateCheckResult } from '../services/updateService'

interface UpdateNotificationProps {
  apiUrl: string
  currentVersion: string
  manualTrigger?: number
  onStatusChange?: (hasUpdate: boolean) => void
}

export function UpdateNotification({
  apiUrl,
  currentVersion,
  manualTrigger = 0,
  onStatusChange,
}: UpdateNotificationProps) {
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState('')

  useEffect(() => {
    let active = true
    const check = async () => {
      try {
        const info = await checkAppUpdate(apiUrl, currentVersion)
        if (active) {
          setUpdateInfo(info)
          if (info.updateAvailable) {
            onStatusChange?.(true)
          }
        }
      } catch {
        // Checagem em background silenciosa
      }
    }

    void check()
    return () => {
      active = false
    }
  }, [apiUrl, currentVersion, manualTrigger, onStatusChange])

  if (!updateInfo || !updateInfo.updateAvailable || dismissed) {
    return null
  }

  const handleInstall = async () => {
    setInstalling(true)
    setInstallError('')
    try {
      await installAppUpdate(updateInfo.downloadUrl, updateInfo.sha256)
    } catch (err) {
      setInstalling(false)
      setInstallError(err instanceof Error ? err.message : 'Falha ao baixar atualização automática.')
    }
  }

  const sizeMb = updateInfo.size ? (updateInfo.size / (1024 * 1024)).toFixed(1) : null

  return (
    <div
      role="region"
      aria-label="Aviso de atualização"
      className="relative overflow-hidden rounded-xl border border-domus-accent/40 bg-gradient-to-r from-domus-surface to-domus-paper p-4 shadow-sm"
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
              Você está na versão <strong>v{currentVersion}</strong>. Para manter a compatibilidade e conexões remotas seguras, atualize seu Domus RemoteDesk.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={installing}
            onClick={() => void handleInstall()}
            className="gap-2 bg-domus-accent text-white hover:bg-domus-accent/90"
          >
            {installing ? (
              <>
                <RefreshCw className="size-3.5 animate-spin" aria-hidden="true" />
                <span>Baixando instalador…</span>
              </>
            ) : (
              <>
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                <span>Atualizar Agora</span>
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={installing}
            onClick={() => window.open(updateInfo.downloadUrl, '_blank')}
            title="Baixar instalador pelo navegador padrão"
            className="gap-1.5"
          >
            <ExternalLink className="size-3" aria-hidden="true" />
            <span>Baixar pelo site</span>
          </Button>

          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Lembrar mais tarde"
            title="Lembrar mais tarde"
            className="rounded p-1 text-domus-muted hover:bg-domus-border/50 hover:text-domus-ink"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {installError && (
        <p className="mt-2 text-xs text-domus-danger font-medium">
          {installError} Tente baixar diretamente pelo site acima.
        </p>
      )}
    </div>
  )
}
