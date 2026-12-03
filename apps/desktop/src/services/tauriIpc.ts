/**
 * Typed Tauri 2.0 IPC Service
 * Wraps native Rust backend commands and event streams for Domus RemoteDesk.
 * Conforms to PROJECT.md § Interface Contracts and worker_m1/handoff.md.
 */

import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'

export type { UnlistenFn }

/** Informações sobre monitores físicos conectados ao agente remoto. */
export interface DisplayInfo {
  id: number
  name: string
  width: number
  height: number
  x?: number
  y?: number
  is_primary: boolean
  scale_factor: number
}

/** Payload de injeção de evento de mouse. */
export interface MouseInputPayload {
  kind: 'move' | 'down' | 'up' | 'click' | 'double_click' | 'scroll'
  x_norm: number
  y_norm: number
  button?: 'left' | 'right' | 'middle'
  delta_x?: number
  delta_y?: number
}

/** Payload de injeção de evento de teclado. */
export interface KeyboardInputPayload {
  kind: 'down' | 'up' | 'type'
  key?: string
  code?: string
  text?: string
  alt: boolean
  ctrl: boolean
  shift: boolean
  meta: boolean
}

/** Payload recebido no evento streaming de frame (`stream:frame`). */
export interface FramePayload {
  display_id: number
  width: number
  height: number
  format: 'jpeg' | string
  data: string // base64 encoded JPEG
  timestamp: number
}

/** Payload recebido no evento de status da stream (`stream:status`). */
export interface StreamStatusPayload {
  state: 'connected' | 'reconnecting' | 'ended' | 'error'
  message?: string
}

/** Payload recebido no evento de erro da stream (`stream:error`). */
export interface StreamErrorPayload {
  code: string
  message: string
}

/** Helper para verificar se está em ambiente Tauri com backend ativo. */
function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

/**
 * Consulta o status de integridade do motor Rust.
 */
export async function getSystemStatus(): Promise<string> {
  if (!isTauriEnvironment()) {
    return 'Domus RemoteDesk Rust Core: Web/Dev (Simulated)'
  }
  return invoke<string>('get_system_status')
}

/**
 * Enumera todos os monitores físicos conectados ao sistema host.
 */
export async function listMonitors(): Promise<DisplayInfo[]> {
  if (!isTauriEnvironment()) {
    return [
      {
        id: 0,
        name: 'Display Primário (Simulado)',
        width: 1920,
        height: 1080,
        is_primary: true,
        scale_factor: 1.0,
      },
    ]
  }
  return invoke<DisplayInfo[]>('list_monitors')
}

/**
 * Inicia o pipeline de captura de tela em tempo real no monitor especificado.
 *
 * @param displayId Identificador do monitor (padrão 0).
 * @param fps Taxa de quadros por segundo (1 a 60, padrão 30).
 * @param quality Qualidade de compressão JPEG (1 a 100, padrão 75).
 */
export async function startCapture(
  displayId: number = 0,
  fps: number = 30,
  quality: number = 75
): Promise<void> {
  if (!isTauriEnvironment()) {
    throw new Error('A captura local exige o aplicativo Tauri.')
  }
  return invoke('start_capture', {
    displayId,
    display_id: displayId,
    fps,
    quality,
  })
}

/**
 * Interrompe o fluxo ativo de captura de tela.
 */
export async function stopCapture(): Promise<void> {
  if (!isTauriEnvironment()) {
    return
  }
  return invoke('stop_capture')
}

/**
 * Injeta evento de mouse normalizado no display remoto.
 */
export async function injectMouse(event: MouseInputPayload): Promise<void> {
  if (!isTauriEnvironment()) {
    return
  }
  return invoke('inject_mouse', { event })
}

/**
 * Injeta evento de teclado ou caractere unicode no sistema remoto.
 */
export async function injectKeyboard(event: KeyboardInputPayload): Promise<void> {
  if (!isTauriEnvironment()) {
    return
  }
  return invoke('inject_keyboard', { event })
}

/**
 * Registra ouvinte para novos quadros de imagem codificados (`stream:frame`).
 */
export async function onFrame(
  handler: (frame: FramePayload) => void
): Promise<UnlistenFn> {
  if (!isTauriEnvironment()) {
    return () => {}
  }
  return listen<FramePayload>('stream:frame', (event) => handler(event.payload))
}

/**
 * Registra ouvinte para transições de estado da conexão de streaming (`stream:status`).
 */
export async function onStatus(
  handler: (status: StreamStatusPayload) => void
): Promise<UnlistenFn> {
  if (!isTauriEnvironment()) {
    return () => {}
  }
  return listen<StreamStatusPayload>('stream:status', (event) =>
    handler(event.payload)
  )
}

/**
 * Registra ouvinte para notificações de erro do motor de captura (`stream:error`).
 */
export async function onError(
  handler: (error: StreamErrorPayload) => void
): Promise<UnlistenFn> {
  if (!isTauriEnvironment()) {
    return () => {}
  }
  return listen<StreamErrorPayload>('stream:error', (event) =>
    handler(event.payload)
  )
}

export const tauriIpc = {
  getSystemStatus,
  listMonitors,
  startCapture,
  stopCapture,
  injectMouse,
  injectKeyboard,
  onFrame,
  onStatus,
  onError,
}

export default tauriIpc
