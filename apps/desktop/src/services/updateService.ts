import { invoke } from '@tauri-apps/api/core'
import { hasNativeAgent } from './agentPairing'

export interface UpdateCheckResult {
  currentVersion: string
  latestVersion: string
  updateAvailable: boolean
  filename?: string
  size?: number
  sha256?: string
  downloadUrl: string
}

function parseSemver(v: string): number[] {
  return v
    .trim()
    .replace(/^v/, '')
    .split('.')
    .map((s) => parseInt(s, 10) || 0)
}

export function isNewer(current: string, latest: string): boolean {
  if (!latest || current === latest) return false
  const c = parseSemver(current)
  const l = parseSemver(latest)
  for (let i = 0; i < Math.max(c.length, l.length); i++) {
    const cv = c[i] ?? 0
    const lv = l[i] ?? 0
    if (lv > cv) return true
    if (lv < cv) return false
  }
  return false
}

export async function checkAppUpdate(apiUrl: string, currentVersion: string): Promise<UpdateCheckResult> {
  if (hasNativeAgent()) {
    try {
      return await invoke<UpdateCheckResult>('check_for_app_update', { apiUrl })
    } catch {
      // Fallback para fetch direto se o IPC falhar
    }
  }

  // Fallback web / dev direto via HTTP
  const origin = apiUrl.replace(/\/$/, '')
  const response = await fetch(`${origin}/download/info`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })

  if (!response.ok) {
    throw new Error(`Servidor retornou HTTP ${response.status}`)
  }

  const data = (await response.json()) as {
    version?: string
    available?: boolean
    filename?: string
    size?: number
    sha256?: string
    downloadUrl?: string
  }

  const latestVersion = data.version || ''
  const available = Boolean(data.available)
  let downloadUrl = data.downloadUrl || '/download'
  if (downloadUrl.startsWith('/')) {
    downloadUrl = `${origin}${downloadUrl}`
  }

  return {
    currentVersion,
    latestVersion,
    updateAvailable: available && isNewer(currentVersion, latestVersion),
    filename: data.filename,
    size: data.size,
    sha256: data.sha256,
    downloadUrl,
  }
}

export async function installAppUpdate(
  downloadUrl: string,
  expectedSha256?: string,
): Promise<void> {
  if (hasNativeAgent()) {
    return invoke<void>('install_app_update', {
      downloadUrl,
      expectedSha256: expectedSha256 || null,
    })
  }

  // Em modo navegador/dev, abre a URL para download direto
  window.open(downloadUrl, '_blank')
}
