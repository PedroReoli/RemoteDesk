import { expect, it } from 'vitest'
import { buildServer } from '../server.js'
import { hashPassword } from '../plugins/password.js'
import { createMockPrisma } from './mockPrisma.js'

it('authenticates active users and denies wrong credentials and revoked accounts', async () => {
  const db = createMockPrisma()
  const password = 'a long test passphrase'
  await db.user.upsert({ where: { id: 'user-1' }, update: {}, create: {
    id: 'user-1', email: 'user@example.com', name: 'Test', passwordHash: await hashPassword(password), role: 'OPERATOR', isActive: true,
  } })
  const app = buildServer({ prisma: db, logger: false })
  try {
    for (const payload of [{ email: 'user@example.com', password: 'wrong' }, { email: 'missing@example.com', password }]) {
      expect((await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload })).statusCode).toBe(401)
    }
    const response = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'user@example.com', password }, headers: { 'idempotency-key': 'secret-must-not-be-cached' } })
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    const headers = { authorization: `Bearer ${response.json().accessToken}` }
    const catalog = await app.inject({ url: '/api/v1/devices', headers })
    expect(catalog.statusCode).toBe(200)
    expect(catalog.headers['cache-control']).toBe('no-store')
    const blockedReplay = await app.inject({ method: 'POST', url: '/api/v1/devices', headers: { ...headers, 'idempotency-key': 'key' }, payload: {
      id: '123456789', clientCompanyId: 'c', hostname: 'h', osName: 'w', osVersion: '1', publicKeyEd25519: 'key',
    } })
    expect(blockedReplay.statusCode).toBe(503)
    expect(blockedReplay.json().code).toBe('IDEMPOTENCY_UNAVAILABLE')
    await db.user.upsert({ where: { id: 'user-1' }, update: { isActive: false }, create: {} as never })
    expect((await app.inject({ url: '/api/v1/devices', headers })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'user@example.com', password } })).statusCode).toBe(401)
  } finally { await app.close() }
})
