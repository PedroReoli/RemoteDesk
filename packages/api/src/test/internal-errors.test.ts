import { Writable } from 'node:stream'
import { expect, it } from 'vitest'
import { buildServer } from '../server.js'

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
