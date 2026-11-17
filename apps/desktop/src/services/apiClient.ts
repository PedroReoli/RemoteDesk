// Credentials stay in memory; VITE_* variables are public build configuration.
const env = (import.meta as unknown as { env?: Record<string, string> }).env ?? {}
let apiUrl = env.VITE_API_URL || 'https://desk.reolicodeapi.com'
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
export function getBearerToken() { return authMethod === 'bearer' ? credential : '' }
export function apiHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (credential) {
    if (authMethod === 'bearer') headers.Authorization = `Bearer ${credential}`
    else headers['x-api-key'] = credential
  }
  return headers
}

const apiError = (status: number) => {
  const messages: Record<number, string> = {
    400: 'Dados rejeitados pela API.',
    401: 'Credencial ausente, inválida ou expirada.',
    403: 'Sua conta não tem permissão ou concessão para esta operação.',
    404: 'Registro não encontrado.',
    409: 'Já existe um pedido incompatível, encerrado ou ainda ativo.',
    429: 'Muitas tentativas. Aguarde antes de tentar novamente.',
    503: 'Serviço ou proteção transacional temporariamente indisponível.',
  }
  return new Error(messages[status] || `API indisponível (HTTP ${status}).`)
}

async function apiJson<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${getApiUrl()}${path}`, {
    ...init,
    cache: 'no-store',
    signal: init.signal ?? AbortSignal.timeout(15000),
    redirect: 'error',
  })
  if (!response.ok) throw apiError(response.status)
  return response.json() as Promise<T>
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return apiJson<T>(path, {
    headers: apiHeaders(), signal: signal ?? AbortSignal.timeout(15000), redirect: 'error',
  })
}

export interface LoginResult { accessToken: string; expiresIn: number }
export async function login(email: string, password: string): Promise<LoginResult> {
  const result = await apiJson<LoginResult>('/api/v1/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
  })
  if (typeof result.accessToken !== 'string' || !result.accessToken || result.accessToken.length > 8192 ||
      !Number.isFinite(result.expiresIn) || result.expiresIn <= 0) throw new Error('Resposta de autenticação inválida.')
  return result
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
  reason?: 'authorization_lost' | 'idle_timeout' | 'peer_disconnected' | 'protocol_error' | 'relay_shutdown'
  createdAt: string
}
export interface SessionRequest {
  id: string; deviceId: string; operatorId: string; scope: 'VIEW' | 'CONTROL'
  status: 'PENDING' | 'APPROVED' | 'DENIED' | 'REVOKED' | 'EXPIRED'; expiresAt: string
}
const requestScopes = ['VIEW', 'CONTROL'] as const
const requestStatuses = ['PENDING', 'APPROVED', 'DENIED', 'REVOKED', 'EXPIRED'] as const
const auditActions = ['session_request:create', 'session_request:approved', 'session_request:denied', 'session_request:revoked', 'transport:opened', 'transport:handshake', 'transport:closed', 'native:media_started', 'native:input_enabled', 'native:input_disabled', 'native:media_stopped', 'native:media_aborted'] as const
const transportCloseReasons = ['authorization_lost', 'idle_timeout', 'peer_disconnected', 'protocol_error', 'relay_shutdown'] as const
function requestId(value: string) {
  const id = value.trim()
  if (!id || id.length > 128) throw new Error('ID de pedido inválido.')
  return id
}
function parseCatalogDevices(value: unknown): CatalogDevice[] {
  if (!Array.isArray(value)) throw new Error('Resposta do catálogo inválida.')
  const ids = new Set<string>()
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Resposta do catálogo inválida.')
    const device = item as Record<string, unknown>
    if (typeof device.id !== 'string' || !device.id || device.id.length > 128 || ids.has(device.id) ||
        typeof device.hostname !== 'string' || !device.hostname ||
        typeof device.osName !== 'string' || !device.osName ||
        typeof device.isOnline !== 'boolean') {
      throw new Error('Resposta do catálogo inválida.')
    }
    ids.add(device.id)
    return device as unknown as CatalogDevice
  })
}
function parseAuditEvents(value: unknown): SessionRequestAuditEvent[] {
  if (!Array.isArray(value) || value.length > 100) throw new Error('Resposta de auditoria inválida.')
  const ids = new Set<string>()
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Resposta de auditoria inválida.')
    const event = item as Record<string, unknown>
    const hasReason = event.reason !== undefined
    if (typeof event.id !== 'string' || !event.id || ids.has(event.id) ||
        typeof event.actor !== 'string' || !event.actor ||
        !auditActions.includes(event.action as typeof auditActions[number]) ||
        typeof event.createdAt !== 'string' || !Number.isFinite(Date.parse(event.createdAt)) ||
        (hasReason && (event.action !== 'transport:closed' || !transportCloseReasons.includes(event.reason as typeof transportCloseReasons[number])))) {
      throw new Error('Resposta de auditoria inválida.')
    }
    ids.add(event.id)
    return event as unknown as SessionRequestAuditEvent
  })
}
function parseSessionRequest(value: unknown): SessionRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Resposta de pedido inválida.')
  const record = value as Record<string, unknown>
  if (typeof record.id !== 'string' || !record.id || record.id.length > 128 ||
      typeof record.deviceId !== 'string' || !record.deviceId || record.deviceId.length > 128 ||
      typeof record.operatorId !== 'string' || !record.operatorId || record.operatorId.length > 128 ||
      !requestScopes.includes(record.scope as typeof requestScopes[number]) ||
      !requestStatuses.includes(record.status as typeof requestStatuses[number]) ||
      typeof record.expiresAt !== 'string' || !Number.isFinite(Date.parse(record.expiresAt))) {
    throw new Error('Resposta de pedido inválida.')
  }
  return record as unknown as SessionRequest
}
export async function listDevices() {
  return parseCatalogDevices(await apiGet<unknown>('/api/v1/devices/'))
}
export async function createSessionRequest(deviceId: string, scope: 'VIEW' | 'CONTROL', idempotencyKey: string) {
  const request = parseSessionRequest(await apiJson<unknown>('/api/v1/session-requests/', {
    method: 'POST', headers: { ...apiHeaders(), 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ deviceId, scope }),
  }))
  if (request.deviceId !== deviceId || request.scope !== scope) throw new Error('Resposta de pedido não corresponde ao dispositivo e à ação solicitados.')
  return request
}
export async function getSessionRequest(id: string) {
  const normalizedId = requestId(id)
  return parseSessionRequest(await apiGet<unknown>(`/api/v1/session-requests/mine/${encodeURIComponent(normalizedId)}`))
}
export async function revokeSessionRequest(id: string) {
  const normalizedId = requestId(id)
  const request = parseSessionRequest(await apiJson<unknown>(`/api/v1/session-requests/mine/${encodeURIComponent(normalizedId)}/revoke`, {
    method: 'POST', headers: apiHeaders(),
  }))
  if (request.id !== normalizedId || request.status !== 'REVOKED') throw new Error('A API não confirmou a revogação do pedido solicitado.')
  return request
}
export async function getSessionRequestAudit(id: string) {
  const normalizedId = requestId(id)
  return parseAuditEvents(await apiGet<unknown>(`/api/v1/session-requests/mine/${encodeURIComponent(normalizedId)}/audit`))
}
