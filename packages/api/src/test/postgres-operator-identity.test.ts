import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { PrismaClient } from '@remotedesk/database'
import { expect, it } from 'vitest'
import { buildServer } from '../server.js'
import { hashPassword } from '../plugins/password.js'

const url = process.env.REMOTEDESK_TEST_DATABASE_URL
const safe = url && new URL(url).hostname === '127.0.0.1' && new URL(url).pathname === '/remotedesk_validation'
it.skipIf(!safe)('registers, races rotation and revokes an account key with password and audit', async () => {
  const db = new PrismaClient({ datasources: { db: { url } } }); const app = buildServer({ prisma: db, logger: false }); await app.ready()
  try {
    const id = randomUUID(); const password: string = randomUUID()
    await db.user.create({ data: { id, email: `${id}@example.invalid`, name: 'test', role: 'OPERATOR', passwordHash: await hashPassword(password) } })
    const headers = { authorization: 'Bearer ' + app.jwt.sign({ sub: id }, { expiresIn: '5m' }) }
    const createPayload = (expectedVersion: number) => {
      const pair = generateKeyPairSync('ed25519'); const publicKey = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
      return { password, expectedVersion, publicKey, signature: sign(null, Buffer.from(JSON.stringify(['remotedesk-operator-key:v1', id, expectedVersion, publicKey])), pair.privateKey).toString('base64url') }
    }
    const payload = createPayload(0); const send = (p: typeof payload) => app.inject({ method: 'POST', url: '/api/v1/operator-identity/', headers, payload: p })
    expect((await send({ ...payload, password: 'wrong' })).statusCode).toBe(403)
    expect((await send({ ...payload, signature: payload.signature.slice(0, -1) + (payload.signature.endsWith('A') ? 'B' : 'A') })).statusCode).toBe(400)
    expect((await send(payload)).json().version).toBe(1)
    const rotation = createPayload(1); const raced = await Promise.all([send(rotation), send(rotation)])
    expect(raced.map(r => r.statusCode).sort()).toEqual([200, 409])
    expect((await app.inject({ method: 'POST', url: '/api/v1/operator-identity/revoke', headers, payload: { password } })).statusCode).toBe(200)
    expect((await send(rotation)).statusCode).toBe(429)
    await db.$executeRaw`UPDATE operator_password_limits SET "windowStart" = CURRENT_TIMESTAMP - INTERVAL '2 minutes' WHERE "userId" = ${id}`
    expect((await send(rotation)).statusCode).toBe(409)
    expect(await db.aiAction.count({ where: { actor: id, action: { startsWith: 'operator_identity:' } } })).toBe(3)
  } finally { await app.close(); await db.$disconnect() }
}, 30000)
