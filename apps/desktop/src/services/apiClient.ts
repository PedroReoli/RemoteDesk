// Credentials stay in memory; VITE_* variables are public build configuration.
const env = (import.meta as unknown as { env?: Record<string, string> }).env ?? {}
let apiUrl = env.VITE_API_URL || 'http://localhost:3001'
let credential = ''
let authMethod: 'bearer' | 'apiKey' = 'bearer'

export function configureApi(url: string, secret: string, method: typeof authMethod) {
  const parsed = new URL(url.trim())
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname))) {
    throw new Error('Use HTTPS ou HTTP somente em localhost.')
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('A URL da API não pode conter credenciais, query ou fragmento.')
  }
  apiUrl = parsed.href.replace(/\/$/, '')
  credential = secret.trim()
  authMethod = method
}

export function getApiUrl() { return apiUrl.replace(/\/$/, '') }
export function apiHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (credential) {
    if (authMethod === 'bearer') headers.Authorization = `Bearer ${credential}`
    else headers['x-api-key'] = credential
  }
  return headers
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${getApiUrl()}${path}`, {
    headers: apiHeaders(), signal: signal ?? AbortSignal.timeout(15000), redirect: 'error',
  })
  if (!response.ok) {
    const messages: Record<number, string> = {
      401: 'Credencial ausente ou expirada. Configure o acesso à API.',
      403: 'Sua credencial não tem permissão para esta operação.',
      404: 'Registro não encontrado.',
    }
    throw new Error(messages[response.status] || `API indisponível (HTTP ${response.status}).`)
  }
  return response.json() as Promise<T>
}

export interface CatalogDevice {
  id: string
  hostname: string
  osName: string
  isOnline: boolean
}
export interface SessionRequestAuditEvent {
  id: string
  actor: string
  action: string
  createdAt: string
}
export const listDevices = () => apiGet<CatalogDevice[]>('/api/v1/devices/')
export const getSessionRequestAudit = (id: string) =>
  apiGet<SessionRequestAuditEvent[]>(`/api/v1/session-requests/mine/${encodeURIComponent(id.trim())}/audit`)
