/**
 * MCP Bridge Client — Frontend ↔ API /api/v1/mcp/* (Sprint 2 fechamento).
 * Contratos alinhados a packages/api/src/routes/mcp.ts:
 *  POST /api/v1/mcp/commands  { deviceId, command, args } → { accepted, commandId, deviceId }
 *  GET  /api/v1/mcp/state?deviceId=… → { deviceId, state, updatedAt } | 404
 *  POST /api/v1/mcp/screenshot { deviceId } → { ok, deviceId, requestedAt }
 * Auth: Bearer JWT (VITE_API_TOKEN) e/ou x-api-key (VITE_MCP_API_KEY).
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

function baseUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string> }).env ?? {}
  return (env.VITE_API_URL || 'http://localhost:3000').replace(/\/$/, '')
}

function authHeaders(): Record<string, string> {
  const env = (import.meta as unknown as { env?: Record<string, string> }).env ?? {}
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = env.VITE_API_TOKEN || ''
  const apiKey = env.VITE_MCP_API_KEY || ''
  if (token) headers.Authorization = `Bearer ${token}`
  if (apiKey) headers['x-api-key'] = apiKey
  return headers
}

async function parseOrThrow(res: Response, url: string): Promise<unknown> {
  if (!res.ok) {
    let detail = ''
    try {
      detail = await res.text()
    } catch {
      detail = ''
    }
    throw new McpClientError(
      `MCP ${res.status} em ${url}${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      res.status
    )
  }
  return res.json() as Promise<unknown>
}

export async function sendCommand(
  deviceId: string,
  command: McpUiCommand | string,
  args: McpCommandArgs = {},
  fetchFn: typeof fetch = fetch
): Promise<McpCommandResult> {
  if (!deviceId.trim()) throw new McpClientError('deviceId é obrigatório', 400)
  if (!String(command).trim()) throw new McpClientError('command é obrigatório', 400)
  const url = `${baseUrl()}/api/v1/mcp/commands`
  const res = await fetchFn(url, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ deviceId, command, args }),
  })
  return (await parseOrThrow(res, url)) as McpCommandResult
}

export async function getMcpState(
  deviceId: string,
  fetchFn: typeof fetch = fetch
): Promise<McpDeviceState | null> {
  if (!deviceId.trim()) throw new McpClientError('deviceId é obrigatório', 400)
  const url = `${baseUrl()}/api/v1/mcp/state?deviceId=${encodeURIComponent(deviceId)}`
  const res = await fetchFn(url, { headers: authHeaders() })
  if (res.status === 404) return null
  return (await parseOrThrow(res, url)) as McpDeviceState
}

export async function requestScreenshot(
  deviceId: string,
  fetchFn: typeof fetch = fetch
): Promise<McpScreenshotResult> {
  if (!deviceId.trim()) throw new McpClientError('deviceId é obrigatório', 400)
  const url = `${baseUrl()}/api/v1/mcp/screenshot`
  const res = await fetchFn(url, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ deviceId }),
  })
  return (await parseOrThrow(res, url)) as McpScreenshotResult
}

export const mcpClient = { sendCommand, getMcpState, requestScreenshot, baseUrl }
export default mcpClient
