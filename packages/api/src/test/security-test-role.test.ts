import { randomBytes } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { buildServer } from '../server.js'
import { accountHeaders } from './authFixture.js'
import { createMockPrisma } from './mockPrisma.js'

afterEach(() => vi.unstubAllEnvs())

it.each(['test', 'development', 'production'])('ignores role headers in %s', async environment => {
  vi.stubEnv('NODE_ENV', environment)
  vi.stubEnv('VITEST', 'true')
  vi.stubEnv('JWT_SECRET', randomBytes(32).toString('hex'))
  const prisma = createMockPrisma()
  const app = buildServer({ prisma, logger: false })
  try {
    await app.ready()
    const url = '/api/v1/devices'
    const roleHeader = { 'x-test-role': 'ADMIN' }
    expect((await app.inject({ url, headers: roleHeader })).statusCode).toBe(401)

    const viewer = await accountHeaders(app, prisma, 'CLIENT_VIEWER')
    const denied = await app.inject({
      method: 'POST',
      url,
      headers: { ...viewer, ...roleHeader },
      payload: { id: '111222333', clientCompanyId: 'c1', hostname: 'H', osName: 'W', osVersion: '1', publicKeyEd25519: 'k' },
    })
    expect(denied.statusCode).toBe(403)
    expect(denied.json().required).toBe('OPERATOR')
  } finally {
    await app.close()
  }
})
