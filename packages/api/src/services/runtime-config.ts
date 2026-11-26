import { isIP } from 'node:net'

const LOG_LEVELS = new Set(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'])

export function apiListenHost(value?: string): string {
  const host = value?.trim() || '127.0.0.1'
  if (isIP(host) === 0) throw new Error('API_HOST must be an explicit IP address')
  return host
}

export function logLevel(value?: string): string {
  const level = value?.trim().toLowerCase() || 'info'
  if (!LOG_LEVELS.has(level)) throw new Error('LOG_LEVEL must be trace, debug, info, warn, error, fatal, or silent')
  return level
}

export function corsOrigin(value?: string): string | false {
  const configured = value?.trim()
  if (!configured) return false
  let origin: URL
  try {
    origin = new URL(configured)
  } catch {
    throw new Error('CORS_ORIGIN must be one exact HTTP(S) origin')
  }
  const localHttp = origin.protocol === 'http:' &&
    ['tauri.localhost', 'localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
  if ((origin.protocol !== 'https:' && !localHttp) || origin.hostname.includes('*') || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash || origin.origin !== configured) {
    throw new Error('CORS_ORIGIN must be one exact HTTPS origin or an approved local app origin')
  }
  return origin.origin
}
