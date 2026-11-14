import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiHeaders, configureApi, createSessionRequest, getBearerToken, getSessionRequest, getSessionRequestAudit, listDevices, login, revokeSessionRequest } from '../services/apiClient'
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
    expect(fetchMock.mock.calls[0][1].cache).toBe('no-store')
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

  it('rejects invalid request IDs before issuing a network request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(getSessionRequest('   ')).rejects.toThrow('ID de pedido inválido')
    await expect(revokeSessionRequest('x'.repeat(129))).rejects.toThrow('ID de pedido inválido')
    await expect(getSessionRequestAudit('   ')).rejects.toThrow('ID de pedido inválido')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('validates catalog records and rejects duplicate device IDs', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => [{ id: 'd1', hostname: 'host-1', osName: 'Windows', isOnline: true }] })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ id: 'd1', hostname: 'host-1', osName: 'Windows', isOnline: true }, { id: 'd1', hostname: 'host-2', osName: 'Windows', isOnline: false }] })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ id: 'd2', hostname: 'host-2', osName: 'Windows', isOnline: 'yes' }] })
    vi.stubGlobal('fetch', fetchMock)
    await expect(listDevices()).resolves.toHaveLength(1)
    await expect(listDevices()).rejects.toThrow('catálogo inválida')
    await expect(listDevices()).rejects.toThrow('catálogo inválida')
  })

  it('validates audit actions, reasons, timestamps and the 100-event limit', async () => {
    const valid = { id: 'e1', actor: 'u1', action: 'transport:closed', reason: 'peer_disconnected', createdAt: '2026-11-14T10:00:00.000Z' }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => [valid] })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ ...valid, action: 'transport:unknown' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ ...valid, action: 'transport:opened' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ ...valid, createdAt: 'not-a-date' }] })
      .mockResolvedValueOnce({ ok: true, json: async () => Array.from({ length: 101 }, (_, index) => ({ ...valid, id: `e${index}` })) })
    vi.stubGlobal('fetch', fetchMock)
    await expect(getSessionRequestAudit('r1')).resolves.toEqual([valid])
    await expect(getSessionRequestAudit('r1')).rejects.toThrow('auditoria inválida')
    await expect(getSessionRequestAudit('r1')).rejects.toThrow('auditoria inválida')
    await expect(getSessionRequestAudit('r1')).rejects.toThrow('auditoria inválida')
    await expect(getSessionRequestAudit('r1')).rejects.toThrow('auditoria inválida')
  })

  it('accepts authenticated native media lifecycle audit actions', async () => {
    const events = [
      { id: 'e1', actor: 'agent:d1', action: 'native:media_started', createdAt: '2026-11-14T10:00:00.000Z' },
      { id: 'e2', actor: 'agent:d1', action: 'native:input_enabled', createdAt: '2026-11-14T10:00:00.000Z' },
      { id: 'e3', actor: 'agent:d1', action: 'native:input_disabled', createdAt: '2026-11-14T10:01:00.000Z' },
      { id: 'e4', actor: 'agent:d1', action: 'native:media_stopped', createdAt: '2026-11-14T10:01:00.000Z' },
      { id: 'e5', actor: 'agent:d1', action: 'native:media_aborted', createdAt: '2026-11-14T10:01:00.000Z' },
    ]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => events }))
    await expect(getSessionRequestAudit('r1')).resolves.toEqual(events)
  })

  it('uses only operator-owned endpoints to refresh and revoke a request', async () => {
    const record = { id: 'request/a', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', expiresAt: '2099-11-14T10:00:00.000Z' }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...record, status: 'APPROVED' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...record, status: 'REVOKED' }) })
    vi.stubGlobal('fetch', fetchMock)
    configureApi('https://api.example.test', 'test-bearer', 'bearer')
    await getSessionRequest('request/a')
    await revokeSessionRequest('request/a')
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/api/v1/session-requests/mine/request%2Fa')
    expect(fetchMock.mock.calls[0][1].method).toBeUndefined()
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.example.test/api/v1/session-requests/mine/request%2Fa/revoke')
    expect(fetchMock.mock.calls[1][1].method).toBe('POST')
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer test-bearer')
  })

  it('rejects malformed or mismatched session request responses', async () => {
    const valid = { id: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', status: 'PENDING', expiresAt: '2099-11-14T10:00:00.000Z' }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...valid, deviceId: 'other' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...valid, expiresAt: 'not-a-date' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...valid, status: 'APPROVED' }) })
    vi.stubGlobal('fetch', fetchMock)
    configureApi('https://api.example.test', 'test-bearer', 'bearer')
    await expect(createSessionRequest('d1', 'VIEW', 'key-1')).rejects.toThrow('não corresponde')
    await expect(getSessionRequest('r1')).rejects.toThrow('inválida')
    await expect(revokeSessionRequest('r1')).rejects.toThrow('não confirmou')
  })

  it('logs in without an Authorization header and creates an idempotent session request with the returned token', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ accessToken: 'operator-jwt-test-only', expiresIn: 900 }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'CONTROL', status: 'PENDING', expiresAt: '2026-11-14T10:00:00.000Z' }) })
    vi.stubGlobal('fetch', fetchMock)
    configureApi('https://api.example.test', '', 'bearer')
    const authenticated = await login(' Operator@Example.Test ', 'password-test-only')
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.test/api/v1/auth/login')
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ email: 'Operator@Example.Test', password: 'password-test-only' })
    configureApi('https://api.example.test', authenticated.accessToken, 'bearer')
    await createSessionRequest('d1', 'CONTROL', 'request-key-123456789')
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer operator-jwt-test-only')
    expect(fetchMock.mock.calls[1][1].headers['Idempotency-Key']).toBe('request-key-123456789')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ deviceId: 'd1', scope: 'CONTROL' })
    expect(getBearerToken()).toBe('operator-jwt-test-only')
  })

  it('rejects malformed login responses without configuring a credential', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ accessToken: '', expiresIn: 0 }) }))
    configureApi('https://api.example.test', '', 'bearer')
    await expect(login('operator@example.test', 'password-test-only')).rejects.toThrow('inválida')
    expect(getBearerToken()).toBe('')
  })
})
