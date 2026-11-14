import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@remotedesk/database'
import { expect, it } from 'vitest'
import { buildServer } from '../server.js'
import { hashPassword } from '../plugins/password.js'

const url = process.env.REMOTEDESK_TEST_DATABASE_URL
const safe = url && new URL(url).hostname === '127.0.0.1' && new URL(url).pathname === '/remotedesk_validation'
it.skipIf(!safe)('limits concurrent login attempts per account and restores access after the window', async () => {
  const db = new PrismaClient({ datasources: { db: { url } } }); const app = buildServer({ prisma: db, logger: false }); await app.ready()
  try {
    const id = randomUUID(); const email = `${id}@example.invalid`; const password: string = randomUUID()
    await db.user.create({ data: { id, email, name: 'test', role: 'OPERATOR', passwordHash: await hashPassword(password) } })
    const login = (secret: string) => app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password: secret } })
    const outcomes = await Promise.all(Array.from({ length: 6 }, () => login('incorrect')))
    expect(outcomes.every(r => r.statusCode === 401)).toBe(true)
    expect((await login(password)).statusCode).toBe(401)
    const rows = await db.$queryRaw<Array<{attempts: number}>>`SELECT attempts FROM operator_password_limits WHERE "userId" = ${id}`
    expect(rows[0].attempts).toBe(6)
    await db.$executeRaw`UPDATE operator_password_limits SET "windowStart" = CURRENT_TIMESTAMP - INTERVAL '2 minutes' WHERE "userId" = ${id}`
    expect((await login(password)).statusCode).toBe(200)
  } finally { await app.close(); await db.$disconnect() }
}, 30000)
