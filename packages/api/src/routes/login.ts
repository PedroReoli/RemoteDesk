import type { FastifyPluginAsync } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'
import { verifyPassword } from '../plugins/password.js'
import { allowOperatorPasswordAttempt } from '../services/operator-password-limit.js'

export const loginRoutes: FastifyPluginAsync<{ prisma?: PrismaClient }> = async (app, opts) => {
  const db = opts.prisma ?? defaultPrisma
  app.post('/login', {
    schema: {
      operationId: 'login', summary: 'Authenticate an active account', tags: ['auth'],
      body: { type: 'object', required: ['email', 'password'], additionalProperties: false, properties: {
        email: { type: 'string', minLength: 1, maxLength: 254 }, password: { type: 'string', minLength: 1, maxLength: 256 },
      } },
      response: { 200: { type: 'object', properties: { accessToken: { type: 'string' }, expiresIn: { type: 'number' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, code: { type: 'string' } } } },
    },
  }, async (request, reply) => {
    const { email, password } = request.body as { email: string; password: string }
    const found = await db.user.findUnique({ where: { email: email.trim().toLowerCase() } })
    if (!found) {
      await verifyPassword(password, 'scrypt-v1$00000000000000000000000000000000$' + '00'.repeat(64))
      return reply.code(401).send({ error: 'Invalid credentials', code: 'INVALID_CREDENTIALS' })
    }
    const user = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${found.id} FOR UPDATE`
      const current = await tx.user.findUnique({ where: { id: found.id } })
      if (!current || !current.isActive || current.deletedAt) return null
      if (!(await allowOperatorPasswordAttempt(tx, current.id))) return null
      return await verifyPassword(password, current.passwordHash) ? current : null
    })
    if (!user) return reply.code(401).send({ error: 'Invalid credentials', code: 'INVALID_CREDENTIALS' })
    const accessToken = await reply.jwtSign({ sub: user.id, role: user.role }, { expiresIn: '15m' })
    return reply.header('cache-control', 'no-store').send({ accessToken, expiresIn: 900 })
  })
}
