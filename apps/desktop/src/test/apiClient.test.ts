import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiHeaders, configureApi, getSessionRequestAudit, listDevices } from '../services/apiClient'
import { sendCommand } from '../services/mcpClient'

afterEach(() => {
  configureApi('http://localhost:3000', '', 'bearer')
  vi.unstubAllGlobals()
})

describe('API desktop contracts', () => {
  it('uses runtime auth for catalog, blocks MCP and never persists credentials', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [] })
    vi.stubGlobal('fetch', fetchMock)
    configureApi('https://example.test/', 'example-test-only', 'apiKey')
    await listDevices()
    await expect(sendCommand('123456789', 'state')).rejects.toThrow('bloqueados')
    expect(fetchMock.mock.calls[0][0]).toBe('https://example.test/api/v1/devices/')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][1].headers['x-api-key']).toBe('example-test-only')
    expect(storage).not.toHaveBeenCalled()
    storage.mockRestore()
    configureApi('http://localhost:3000', '', 'bearer')
    expect(apiHeaders().Authorization).toBeUndefined()
    expect(apiHeaders()['x-api-key']).toBeUndefined()
  })

  it('rejects insecure remote URLs and embedded credentials', () => {
    for (const url of ['http://example.test', 'https://user:password@example.test', 'https://example.test/?token=test']) {
      expect(() => configureApi(url, '', 'bearer')).toThrow()
    }
  })

  it.each([401, 403, 404, 500])('surfaces HTTP %s without exposing response bodies', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status }))
    await expect(listDevices()).rejects.toThrow()
  })

  it('encodes request IDs and uses the operator-owned audit endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] })
    vi.stubGlobal('fetch', fetchMock)
    configureApi('http://localhost:3000', 'test-bearer', 'bearer')
    await getSessionRequestAudit('request/a')
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/api/v1/session-requests/mine/request%2Fa/audit')
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer test-bearer')
  })
})
