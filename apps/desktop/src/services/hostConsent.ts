import { invoke } from '@tauri-apps/api/core'
import { hasNativeAgent } from './agentPairing'

export interface HostEntry {
  request: { id: string; deviceId: string; operatorId: string; scope: 'VIEW' | 'CONTROL'; status: string; expiresAt: string }
  localStatus: string
  message: string
}
function native() {
  if (!hasNativeAgent()) throw new Error('Consentimento exige o aplicativo Windows instalado.')
}
export async function listHostRequests() { native(); return invoke<HostEntry[]>('list_host_requests') }
// No renderer API accepts an APPROVE boolean. The native dialog decides.
export async function reviewHostRequest(requestId: string) { native(); return invoke<HostEntry[]>('review_host_request', { requestId }) }
export async function revokeHostRequest(requestId: string) { native(); return invoke<HostEntry[]>('revoke_host_request', { requestId }) }
export async function hostConsentStatus() { native(); return invoke<HostEntry[]>('host_consent_status') }
export async function reconcileHostRevocations() { native(); return invoke<HostEntry[]>('reconcile_host_revocations') }
