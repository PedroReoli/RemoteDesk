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
