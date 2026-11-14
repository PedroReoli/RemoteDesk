import { getApiUrl as baseUrl } from './apiClient'
/**
 * MCP Bridge Client — Frontend ↔ API /api/v1/mcp/* (Sprint 2 fechamento).
 * Contratos alinhados a packages/api/src/routes/mcp.ts:
 *  POST /api/v1/mcp/commands  { deviceId, command, args } → { accepted, commandId, deviceId }
 *  GET  /api/v1/mcp/state?deviceId=… → { deviceId, state, updatedAt } | 404
 *  POST /api/v1/mcp/screenshot { deviceId } → { ok, deviceId, requestedAt }
 * Auth: credencial de runtime em memória, configurada pelo operador.
 */

export interface McpCommandArgs {
  [key: string]: unknown
}

export type McpUiCommand =
  | 'click'
  | 'double_click'
  | 'move'
  | 'type'
  | 'key'
  | 'scroll'
  | 'screenshot'
  | 'exec'
  | 'state'

export interface McpCommandResult {
  accepted: boolean
  commandId: string
  deviceId: string
}

export interface McpDeviceState {
  deviceId: string
  state: unknown
  updatedAt: string
}

export interface McpScreenshotResult {
  ok: boolean
  deviceId: string
  requestedAt: string
}

export class McpClientError extends Error {
  status: number
  constructor(message: string, status = 0) {
    super(message)
    this.name = 'McpClientError'
    this.status = status
  }
}

export async function sendCommand(
  _deviceId: string,
  _command: McpUiCommand | string,
  _args: McpCommandArgs = {},
  _fetchFn: typeof fetch = fetch
): Promise<McpCommandResult> {
  throw new McpClientError('Comandos remotos bloqueados até consentimento e transporte seguros.', 503)
}

export async function getMcpState(
  _deviceId: string,
  _fetchFn: typeof fetch = fetch
): Promise<McpDeviceState | null> {
  throw new McpClientError('Sessão remota indisponível nesta integração.', 503)
}

export async function requestScreenshot(
  _deviceId: string,
  _fetchFn: typeof fetch = fetch
): Promise<McpScreenshotResult> {
  throw new McpClientError('Captura remota bloqueada até autorização segura no host.', 503)
}
export const mcpClient = { sendCommand, getMcpState, requestScreenshot, baseUrl }
export default mcpClient
