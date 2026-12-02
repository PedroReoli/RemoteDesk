import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { hasNativeAgent } from './agentPairing'
import type { KeyboardInputPayload, MouseInputPayload, FramePayload } from './tauriIpc'
import type { RelayStatus } from './relay'
export type SessionInput = ({ device: 'mouse' } & MouseInputPayload) | ({ device: 'keyboard' } & KeyboardInputPayload)
export interface SessionFrame { requestId: string; generation: number; frame: FramePayload }
function native() { if (!hasNativeAgent()) throw new Error('IO remoto exige o aplicativo Windows instalado.') }
export async function startNativeSession(requestId: string, generation: number, displayId: number) { native(); return invoke<RelayStatus>('start_native_session', { requestId, generation, displayId }) }
export async function openSessionView(requestId: string, generation: number) { native(); return invoke<RelayStatus>('open_session_view', { requestId, generation }) }
export async function closeNativeSession(requestId: string, generation: number) { native(); return invoke<void>('close_native_session', { requestId, generation }) }
export async function sendSessionInput(requestId: string, generation: number, event: SessionInput) { native(); return invoke<void>('send_session_input', { requestId, generation, event }) }
export async function releaseSessionInput(requestId: string, generation: number) { native(); return invoke<void>('release_session_input', { requestId, generation }) }
export async function pauseNativeControl(requestId: string, generation: number) { native(); return invoke<RelayStatus>('pause_native_control', { requestId, generation }) }
export async function onSessionFrame(callback: (frame: SessionFrame) => void): Promise<UnlistenFn> { native(); return listen<SessionFrame>('session:frame', e => callback(e.payload)) }
export async function onSessionEnded(callback: (event: { requestId: string; generation: number }) => void): Promise<UnlistenFn> { native(); return listen<{ requestId: string; generation: number }>('session:ended', e => callback(e.payload)) }
