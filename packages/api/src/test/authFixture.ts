import type { PrismaClient } from '@remotedesk/database'
import type { FastifyInstance } from 'fastify'
import type { Role } from '../plugins/auth.js'

export async function accountHeaders(app: FastifyInstance, prisma: PrismaClient, role: Role) {
  const id = `route-test-${role.toLowerCase()}`
  await prisma.user.upsert({
    where: { id },
    create: { id, email: `${id}@example.invalid`, name: id, role, isActive: true, passwordHash: 'unusable-test-fixture' },
    update: {},
  })
  return { authorization: `Bearer ${app.jwt.sign({ sub: id }, { expiresIn: '15m' })}` }
}
