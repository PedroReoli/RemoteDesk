import { invoke } from '@tauri-apps/api/core'

export interface AgentIdentityResult {
  deviceId: string
  status: 'identity_verified_remote_access_blocked'
  expiresIn: number
  fingerprint: string
}

export interface LocalAgentIdentity { origin: string; deviceId: string; fingerprint: string; publicKey: string }
export async function prepareAgentIdentity(apiUrl: string, deviceId: string) {
  requireNative()
  return invoke<LocalAgentIdentity>('prepare_agent_identity', { apiUrl, deviceId })
}

export function hasNativeAgent() {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}
function requireNative() {
  if (!hasNativeAgent()) throw new Error('Pareamento exige o aplicativo Windows instalado.')
}
export async function acceptAgentInvitation(apiUrl: string, deviceId: string, invitationId: string, token: string, expectedFingerprint: string) {
  requireNative()
  return invoke<AgentIdentityResult>('accept_agent_invitation', { apiUrl, deviceId, invitationId, token, expectedFingerprint })
}
export async function authenticateAgent(apiUrl: string, deviceId: string) {
  requireNative()
  return invoke<AgentIdentityResult>('authenticate_agent', { apiUrl, deviceId })
}
export async function clearAgentAuth() {
  requireNative()
  await invoke('clear_agent_auth')
}
