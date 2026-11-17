import { invoke } from '@tauri-apps/api/core'
import { hasNativeAgent } from './agentPairing'
import type { RelayStatus } from './relay'

export interface SupportRequest { id: string; deviceId: string; operatorId: string; scope: 'VIEW' | 'CONTROL'; status: 'PENDING' | 'APPROVED' | 'DENIED' | 'REVOKED' | 'EXPIRED'; expiresAt: string }
export interface SupportResult { request: SupportRequest; hostname: string; hostPublicKey: string; mode: 'ONCE' | 'RECURRING' }
export interface OperatorSession { accessToken: string; expiresIn: number; expiresAt: number; userId: string; name: string; fingerprint: string }
export interface SupportCode { id: string; deviceId: string; mode: 'ONCE' | 'RECURRING'; scope: 'VIEW' | 'CONTROL'; expiresAt: string | null; consumedAt: string | null; revokedAt: string | null; operatorId: string | null; operatorName: string | null; code?: string }
export interface SupportEvent { id: string; action: string; createdAt: string }
export interface HostSnapshot { deviceId: string; codes: SupportCode[]; events: SupportEvent[] }
export interface TrustedConnection extends SupportCode { hostname: string }
export interface PreparedHost { deviceId: string; hostname: string; fingerprint: string }
function native() { if (!hasNativeAgent()) throw new Error('Use o aplicativo Windows para receber ou prestar suporte.') }

export async function prepareSupportHost(apiUrl: string) {
  native(); return invoke<PreparedHost>('prepare_support_host', { apiUrl })
}
export async function restoreSupportHost(apiUrl: string) {
  native(); return invoke<{ deviceId: string } | null>('restore_support_host', { apiUrl })
}
export async function hostCall<T>(apiUrl: string, action: 'snapshot' | 'create' | 'revoke', options: { id?: string; mode?: string; scope?: string; acknowledged?: boolean } = {}) {
  native(); return invoke<T>('support_host_call', { apiUrl, action, id: options.id ?? null, mode: options.mode ?? null, scope: options.scope ?? null, acknowledged: options.acknowledged ?? null })
}
export async function operatorLogin(apiUrl: string, email: string, password: string): Promise<OperatorSession> {
  native();
  const session = await invoke<Omit<OperatorSession, 'expiresAt'>>('support_operator_login', { apiUrl, email, password })
  if (!session.accessToken || !Number.isFinite(session.expiresIn) || session.expiresIn <= 0 || session.expiresIn > 900) throw new Error('Credencial inválida ou expirada.')
  return { ...session, expiresAt: Date.now() + session.expiresIn * 1000 }
}
export async function operatorCall<T>(apiUrl: string, token: string, action: 'redeem' | 'connections' | 'request' | 'status' | 'revoke' | 'audit' | 'forget', options: { id?: string; code?: string } = {}) {
  native(); return invoke<T>('support_operator_call', { apiUrl, token, action, id: options.id ?? null, code: options.code ?? null })
}
export async function connectSupportHost(apiUrl: string, requestId: string) {
  native(); return invoke<RelayStatus>('connect_support_host', { apiUrl, requestId })
}
export async function connectSupportOperator(apiUrl: string, requestId: string, token: string) {
  native(); return invoke<RelayStatus>('connect_support_operator', { apiUrl, requestId, token })
}
export const statusLabels: Record<SupportRequest['status'], string> = { PENDING: 'Aguardando aprovação', APPROVED: 'Aprovado pela pessoa atendida', DENIED: 'Recusado', REVOKED: 'Cancelado', EXPIRED: 'Expirado' }
export const scopeLabel = (scope: string) => scope === 'CONTROL' ? 'Tela, mouse e teclado' : 'Somente visualização'
export function errorMessage(error: unknown) { return typeof error === 'string' ? error : error instanceof Error ? error.message : 'Operação não confirmada. Atualize o estado e tente novamente.' }
export function eventLabel(action: string): string {
  const labels: Record<string, string> = {
    'support:enroll': 'Computador preparado para receber suporte', 'support:code_created': 'Convite de suporte gerado',
    'support:redeemed': 'Prestador solicitou atendimento', 'support:revoked': 'Autorização de suporte revogada',
    'session_request:create': 'Pedido criado', 'session_request:approved': 'Pedido aprovado', 'session_request:denied': 'Pedido recusado', 'session_request:revoked': 'Pedido cancelado',
    'native:media_started': 'Compartilhamento iniciado no host', 'native:media_stopped': 'Compartilhamento encerrado no host',
    'native:media_aborted': 'Compartilhamento não iniciado', 'native:input_enabled': 'Controle autorizado no host', 'native:input_disabled': 'Controle encerrado no host',
    'transport:opened': 'Canal conectado', 'transport:handshake': 'Identidades verificadas', 'transport:closed': 'Canal encerrado',
  }
  return labels[action] ?? 'Evento de atendimento registrado'
}
