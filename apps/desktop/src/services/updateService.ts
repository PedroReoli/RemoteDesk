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
  canInstall?: boolean
}

const INVALID_METADATA = 'Resposta de atualização inválida.'
const VERSION = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

function versionParts(value: string): number[] | null {
  const match = VERSION.exec(value)
  if (match?.[0] !== value) return null
  const parts = match.slice(1).map(Number)
  return parts.every(part => part <= 0xffff_ffff) ? parts : null
}

export function isNewer(current: string, latest: string): boolean {
  const installed = versionParts(current)
  const candidate = versionParts(latest)
  if (!installed || !candidate) return false
  const firstDifference = candidate.findIndex((part, index) => part !== installed[index])
  return firstDifference >= 0 && candidate[firstDifference] > installed[firstDifference]
}

function updateOrigin(value: string): string {
  const url = new URL(value)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (!(url.protocol === 'https:' || (import.meta.env.DEV && url.protocol === 'http:' && local))
      || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Use a origem HTTPS do servidor de atualizações.')
  }
  return url.origin
}

function parseUpdate(data: unknown, origin: string, currentVersion: string, native: boolean): UpdateCheckResult {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(INVALID_METADATA)
  const value = data as Record<string, unknown>
  const latest = value[native ? 'latestVersion' : 'version']
  const available = value[native ? 'updateAvailable' : 'available']
  if (typeof latest !== 'string' || !versionParts(latest) || typeof available !== 'boolean') throw new Error(INVALID_METADATA)
  const downloadUrl = `${origin}/download`
  const reference = value.downloadUrl ?? '/download'
  if (typeof reference !== 'string' || new URL(reference, downloadUrl).href !== downloadUrl) {
    throw new Error('O instalador precisa usar /download no servidor configurado.')
  }
  const updateAvailable = available && isNewer(currentVersion, latest)
  const sha256 = typeof value.sha256 === 'string' && value.sha256.length === 64 && /^[a-f\d]{64}$/i.test(value.sha256)
    ? value.sha256.toLowerCase()
    : undefined
  if (updateAvailable && !sha256) throw new Error('O servidor não publicou um SHA-256 válido para a atualização.')
  const filename = typeof value.filename === 'string' ? value.filename : undefined
  const size = typeof value.size === 'number' && Number.isSafeInteger(value.size) && value.size > 0 ? value.size : undefined
  const canInstall = native && updateAvailable && value.canInstall === true
  return { currentVersion, latestVersion: latest, updateAvailable, filename, size, sha256, downloadUrl, canInstall }
}

export function installAppUpdate(version: string): Promise<boolean> {
  return invoke<boolean>('install_app_update', { version })
}

export async function checkAppUpdate(apiUrl: string, currentVersion: string): Promise<UpdateCheckResult> {
  const origin = updateOrigin(apiUrl)
  if (hasNativeAgent()) {
    return parseUpdate(await invoke<unknown>('check_for_app_update', { apiUrl: origin }), origin, currentVersion, true)
  }
  const response = await fetch(`${origin}/download/info`, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error(`Servidor retornou HTTP ${response.status}`)
  return parseUpdate(await response.json(), origin, currentVersion, false)
}
