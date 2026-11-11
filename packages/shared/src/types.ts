// Máquina de estados explícita para conexão de suporte (RELATORIO-TIME-v2 §4 Fase 3)
export type ConnectionState =
  | 'idle'
  | 'registering'
  | 'awaiting-consent'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'ended'
  | 'error'

// Modos de operação do aplicativo
export type AppMode = 'host' | 'operator'

// Permissões granulares de acesso (Padrão Apache Guacamole §10.2)
export type AccessPermission = 'view_only' | 'full_control'

// Tipagem estrita de configurações de streaming (Proibido EAV - RELATORIO-TIME-v2 §10.4)
export interface StreamConfig {
  resolutionWidth: number
  resolutionHeight: number
  targetFps: 15 | 30 | 60
  codec: 'h264' | 'vp8' | 'vp9'
  scaleFilter: 'nearest' | 'bilinear' | 'bicubic'
}

// Dispositivo registrado na base Domus
export interface DeviceInfo {
  id: string
  alias: string
  clientCompanyId: string
  clientCompanyName: string
  hostname: string
  os: 'windows' | 'linux' | 'macos'
  isOnline: boolean
  lastSeenAt: string
}

// Evento de auditoria de sessão append-only (RELATORIO-TIME-v2 §10.4)
export interface SessionAuditPayload {
  sessionId: string
  deviceId: string
  operatorId: string
  eventType: 'connected' | 'reconnected' | 'packet_loss' | 'consent_denied' | 'ended'
  ipOrigin: string
  ipTarget: string
  timestamp: string
  details?: Record<string, unknown>
}

// Type guard validators (derived from RELATORIO-TIME-v2 §4 & §10.4)
export function isConnectionState(value: unknown): value is ConnectionState {
  const validStates: ConnectionState[] = [
    'idle',
    'registering',
    'awaiting-consent',
    'connecting',
    'connected',
    'reconnecting',
    'ended',
    'error',
  ]
  return typeof value === 'string' && validStates.includes(value as ConnectionState)
}

export function isAppMode(value: unknown): value is AppMode {
  return value === 'host' || value === 'operator'
}

export function isAccessPermission(value: unknown): value is AccessPermission {
  return value === 'view_only' || value === 'full_control'
}

export function isValidStreamConfig(config: unknown): config is StreamConfig {
  if (typeof config !== 'object' || config === null) return false
  const c = config as Record<string, unknown>
  if (typeof c.resolutionWidth !== 'number' || c.resolutionWidth <= 0) return false
  if (typeof c.resolutionHeight !== 'number' || c.resolutionHeight <= 0) return false
  if (![15, 30, 60].includes(c.targetFps as number)) return false
  if (!['h264', 'vp8', 'vp9'].includes(c.codec as string)) return false
  if (!['nearest', 'bilinear', 'bicubic'].includes(c.scaleFilter as string)) return false
  return true
}

export function isValidDeviceInfo(device: unknown): device is DeviceInfo {
  if (typeof device !== 'object' || device === null) return false
  const d = device as Record<string, unknown>
  if (typeof d.id !== 'string' || !/^\d{3}\s?\d{3}\s?\d{3}$/.test(d.id.trim())) return false
  if (typeof d.clientCompanyId !== 'string' || d.clientCompanyId.trim() === '') return false
  if (typeof d.hostname !== 'string' || d.hostname.trim() === '') return false
  if (!['windows', 'linux', 'macos'].includes(d.os as string)) return false
  if (typeof d.isOnline !== 'boolean') return false
  if (typeof d.lastSeenAt !== 'string' || Number.isNaN(Date.parse(d.lastSeenAt))) return false
  return true
}

export function isValidSessionAuditPayload(payload: unknown): payload is SessionAuditPayload {
  if (typeof payload !== 'object' || payload === null) return false
  const p = payload as Record<string, unknown>
  if (typeof p.sessionId !== 'string' || p.sessionId.trim() === '') return false
  if (typeof p.deviceId !== 'string' || p.deviceId.trim() === '') return false
  if (typeof p.operatorId !== 'string' || p.operatorId.trim() === '') return false
  const validEvents = ['connected', 'reconnected', 'packet_loss', 'consent_denied', 'ended']
  if (!validEvents.includes(p.eventType as string)) return false
  if (typeof p.ipOrigin !== 'string' || p.ipOrigin.trim() === '') return false
  if (typeof p.ipTarget !== 'string' || p.ipTarget.trim() === '') return false
  if (typeof p.timestamp !== 'string' || Number.isNaN(Date.parse(p.timestamp))) return false
  if (p.details !== undefined && (typeof p.details !== 'object' || p.details === null)) return false
  return true
}
