import { isIP } from 'node:net'
import { readFileSync } from 'node:fs'

const LOG_LEVELS = new Set(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'])

export class RuntimeConfigError extends Error {
  constructor(readonly setting: string, description: string) {
    super(`${setting} ${description}`)
  }
}

export function readRelayTlsFile(setting: 'SIGNALING_TLS_CERT_PATH' | 'SIGNALING_TLS_KEY_PATH', path?: string): Buffer {
  if (!path) throw new RuntimeConfigError(setting, 'is required when the signaling relay is enabled')
  try {
    return readFileSync(path)
  } catch {
    throw new RuntimeConfigError(setting, 'must point to a readable PEM file')
  }
}

export function apiListenHost(value?: string): string {
  const host = value?.trim() || '127.0.0.1'
  if (isIP(host) === 0) throw new RuntimeConfigError('API_HOST', 'must be an explicit IP address')
  return host
}

export function logLevel(value?: string): string {
  const level = value?.trim().toLowerCase() || 'info'
  if (!LOG_LEVELS.has(level)) throw new RuntimeConfigError('LOG_LEVEL', 'must be trace, debug, info, warn, error, fatal, or silent')
  return level
}

export function corsOrigin(value?: string): string | false {
  const configured = value?.trim()
  if (!configured) return false
  let origin: URL
  try {
    origin = new URL(configured)
  } catch {
    throw new RuntimeConfigError('CORS_ORIGIN', 'must be one exact HTTP(S) origin')
  }
  const localHttp = origin.protocol === 'http:' &&
    ['tauri.localhost', 'localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
  if ((origin.protocol !== 'https:' && !localHttp) || origin.hostname.includes('*') || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash || origin.origin !== configured) {
    throw new RuntimeConfigError('CORS_ORIGIN', 'must be one exact HTTPS origin or an approved local app origin')
  }
  return origin.origin
}
