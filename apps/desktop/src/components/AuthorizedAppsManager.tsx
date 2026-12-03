import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { AppWindow, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { hasNativeAgent } from '../services/agentPairing'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Checkbox } from './ui/checkbox'

export interface CatalogAppItem {
  appId: string
  label: string
  executable: string
  exePath?: string
  installed: boolean
  authorized?: boolean
  custom?: boolean
}

export function AuthorizedAppsManager({ busy }: { busy: boolean }) {
  const [apps, setApps] = useState<CatalogAppItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    if (!hasNativeAgent()) return
    setLoading(true)
    setError('')
    try {
      const list = await invoke<CatalogAppItem[]>('mcp_apps_list_catalog')
      setApps(Array.isArray(list) ? list : [])
    } catch {
      setError('Não foi possível carregar o catálogo de aplicativos.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function addCustom() {
    setError('')
    try {
      await invoke('mcp_apps_pick_and_add')
      await refresh()
    } catch (err) {
      if (typeof err === 'string' && !err.includes('cancelada')) setError(err)
    }
  }

  async function toggleCustom(id: string, authorized: boolean) {
    await invoke('mcp_apps_toggle_custom', { id, authorized }).catch(() => null)
    await refresh()
  }

  async function removeCustom(id: string) {
    await invoke('mcp_apps_remove_custom', { id }).catch(() => null)
    await refresh()
  }

  const customApps = apps.filter(a => a.custom)
  const installedBuiltins = apps.filter(a => !a.custom && a.installed)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-domus-ink">
          <AppWindow className="size-4 text-domus-cyan" aria-hidden="true" />
          <span>Aplicativos autorizados ({apps.filter(a => a.installed && a.authorized !== false).length} prontos)</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button type="button" size="sm" variant="outline" disabled={busy || loading} onClick={() => void addCustom()}>
            <Plus aria-hidden="true" /> Adicionar aplicativo (.exe)…
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={loading} onClick={() => void refresh()}>
            <RefreshCw className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {error && <p className="text-xs text-domus-danger">{error}</p>}

      {customApps.length > 0 && (
        <ul className="space-y-1.5 text-xs">
          {customApps.map(app => (
            <li key={app.appId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-domus-border/80 px-2.5 py-1.5">
              <label className="flex min-w-0 cursor-pointer items-center gap-2">
                <Checkbox checked={app.authorized !== false} disabled={busy} onChange={e => void toggleCustom(app.appId, e.target.checked)} />
                <span className="font-semibold text-domus-ink">{app.label}</span>
                <span className="font-mono text-[11px] text-domus-muted">({app.appId})</span>
                <Badge variant="neutral">Personalizado</Badge>
              </label>
              <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Remover ${app.label}`} onClick={() => void removeCustom(app.appId)}>
                <Trash2 className="size-3.5 text-domus-danger" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {installedBuiltins.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {installedBuiltins.map(app => (
            <Badge key={app.appId} variant="neutral" className="text-[11px]">
              {app.label} ({app.appId})
            </Badge>
          ))}
        </div>
      )}
    </div>
  )
}
