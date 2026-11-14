import { invoke } from '@tauri-apps/api/core'
import { hasNativeAgent } from './agentPairing'
export interface RelayStatus {
  state: 'connecting' | 'handshaking' | 'ready' | 'closing' | 'closed' | 'error'
  role: string; requestId: string; deviceId: string; operatorId: string; scope: string
  host: string; port: number; received: number; lastKind: string; message: string
  generation?: number; cipherReady?: boolean; live?: boolean; nativeActive?: boolean; viewOpen?: boolean; remoteDisplay?: number | null
  nativeError?: string | null
}
function native() { if (!hasNativeAgent()) throw new Error('Relay exige o aplicativo Windows instalado.') }
export async function connectAgentRelay(requestId: string, port: number) {
  native(); return invoke<RelayStatus>('connect_agent_relay', { requestId, port })
}
export async function connectOperatorRelay(apiUrl: string, requestId: string, token: string, port: number) {
  native(); return invoke<RelayStatus>('connect_operator_relay', { apiUrl, requestId, token, port })
}
export async function connectAgentMutualRelay(requestId: string, port: number, peerPublicKey: string) {
  native(); return invoke<RelayStatus>('connect_agent_mutual_relay', { requestId, port, peerPublicKey })
}
export async function connectOperatorMutualRelay(apiUrl: string, requestId: string, token: string, port: number, peerPublicKey: string) {
  native(); return invoke<RelayStatus>('connect_operator_mutual_relay', { apiUrl, requestId, token, port, peerPublicKey })
}
export async function relayStatus() { native(); return invoke<RelayStatus>('relay_status') }
export async function closeRelay() { native(); return invoke<RelayStatus>('close_relay') }
export async function sendRelaySignal(kind: string, payload: string) { native(); return invoke<void>('send_relay_signal', { kind, payload }) }
