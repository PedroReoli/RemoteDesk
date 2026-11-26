import { Writable } from 'node:stream'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it } from 'vitest'
import { buildServer } from '../server.js'
import { readRelayTlsFile } from '../services/runtime-config.js'

it('logs route templates and outcomes without logging raw request data', async () => {
  const fixture = randomUUID()
  const markers = ['query', 'segment', 'api-key', 'cookie', 'body', 'jwt'].map(field => `${field}-${fixture}`)
  const [query, segment, apiKey, cookie, body, jwt] = markers
  let output = ''
  const stream = new Writable({ write(chunk, _encoding, done) { output += chunk.toString(); done() } })
  const server = buildServer({ logger: { level: 'info', stream } })
  server.post('/test/log-shape/:id', async () => ({ ok: true }))
  try {
    const item = await server.inject({
      method: 'POST', url: `/test/log-shape/${segment}?value=${query}`,
      headers: { 'x-api-key': apiKey, cookie: `session=${cookie}` },
      payload: { value: body },
    })
    expect(item.statusCode).toBe(200)
    const denied = await server.inject({
      url: '/api/v1/devices',
      headers: { authorization: `Bearer ${jwt}`, 'x-api-key': apiKey },
    })
    expect(denied.statusCode).toBe(401)
    const missing = await server.inject({ url: `/unknown/${segment}` })
    expect(missing.statusCode).toBe(404)

    expect(markers.some(marker => output.includes(marker) || denied.body.includes(marker)
      || Object.values(denied.headers).some(value => String(value).includes(marker)))).toBe(false)
    const logs = output.trim().split('\n').map(line => JSON.parse(line))
    expect(logs).toEqual(expect.arrayContaining([
      expect.objectContaining({ requestId: item.headers['x-request-id'], route: '/test/log-shape/:id', statusCode: 200, durationMs: expect.any(Number) }),
      expect.objectContaining({ requestId: denied.headers['x-request-id'], route: '/api/v1/devices', statusCode: 401 }),
      expect.objectContaining({ requestId: missing.headers['x-request-id'], route: 'unmatched', statusCode: 404 }),
    ]))
  } finally {
    await server.close()
  }
})

it('reports the TLS configuration variable without exposing the missing path', () => {
  const path = join(tmpdir(), randomUUID())
  const read = () => readRelayTlsFile('SIGNALING_TLS_KEY_PATH', path)
  expect(read).toThrow('SIGNALING_TLS_KEY_PATH must point to a readable PEM file')
  expect(read).not.toThrow(path)
})

it('correlates unexpected failures without exposing internal details', async () => {
  const detail = 'private database failure detail'
  let output = ''
  const stream = new Writable({
    write(chunk, _encoding, done) {
      output += chunk.toString()
      done()
    },
  })
  const server = buildServer({ logger: { stream } })
  server.get('/test/internal-error', async () => {
    throw Object.assign(new Error(detail), { code: 'PRIVATE_FAILURE' })
  })

  try {
    const response = await server.inject('/test/internal-error')
    expect(response.statusCode).toBe(500)
    expect(response.json()).toMatchObject({ title: 'Internal Server Error', code: 'INTERNAL_ERROR' })
    expect(response.json().requestId).toBe(response.headers['x-request-id'])
    expect(response.body).not.toContain(detail)
    expect(output).toContain('Request failed')
    expect(output).toContain(response.json().requestId)
    expect(output).not.toContain(detail)
    expect(output).not.toContain('PRIVATE_FAILURE')
  } finally {
    await server.close()
  }
})

it('preserves only bounded safe client request IDs', async () => {
  const server = buildServer({ logger: false })
  server.get('/test/request-id', async request => ({ requestId: request.id }))
  try {
    const supplied = 'client-request_123'
    const accepted = await server.inject({ url: '/test/request-id', headers: { 'x-request-id': supplied } })
    expect(accepted.headers['x-request-id']).toBe(supplied)
    expect(accepted.json().requestId).toBe(supplied)
    for (const invalid of ['short', 'bad id with spaces', 'x'.repeat(129)]) {
      const response = await server.inject({ url: '/test/request-id', headers: { 'x-request-id': invalid } })
      expect(response.headers['x-request-id']).not.toBe(invalid)
      expect(response.json().requestId).toBe(response.headers['x-request-id'])
      expect(response.json().requestId).toMatch(/^[0-9a-f-]{36}$/)
    }
  } finally {
    await server.close()
  }
})
