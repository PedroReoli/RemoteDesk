import { invoke } from '@tauri-apps/api/core'
import { hasNativeAgent } from './agentPairing'
export interface OperatorIdentityStatus {
  origin: string; userId: string; version: number; fingerprint: string; publicKey: string
  status: 'NOT_REGISTERED' | 'REGISTER_PENDING' | 'REGISTERED' | 'REVOKE_PENDING' | 'REVOKED'
}
function native() { if (!hasNativeAgent()) throw new Error('Identidade do operador exige o aplicativo Windows instalado.') }
export async function registerOperatorIdentity(apiUrl: string, email: string, password: string, expectedVersion: number) {
  native(); return invoke<OperatorIdentityStatus>('register_operator_identity', { apiUrl, email, password, expectedVersion })
}
export async function revokeOperatorIdentity(apiUrl: string, userId: string, email: string, password: string) {
  native(); return invoke<OperatorIdentityStatus>('revoke_operator_identity', { apiUrl, userId, email, password })
}
export async function operatorIdentityStatus(apiUrl: string, userId: string) {
  native(); return invoke<OperatorIdentityStatus>('operator_identity_status', { apiUrl, userId })
}
