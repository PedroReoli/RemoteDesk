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
