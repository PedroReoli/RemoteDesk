import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { PrismaClient } from '@remotedesk/database'

const url = process.env.REMOTEDESK_TEST_DATABASE_URL
const safe = url && new URL(url).hostname === '127.0.0.1' && new URL(url).pathname === '/remotedesk_validation'

it.skipIf(!safe)('PostgreSQL keeps the active audit trail append-only', async () => {
  const prisma = new PrismaClient({ datasources: { db: { url } } })
  const id = randomUUID()

  try {
    await prisma.aiAction.create({
      data: { id, actor: 'test', action: 'test:append_only', status: 'original' },
    })

    await expect(prisma.$executeRaw`
      UPDATE "ai_actions" SET "status" = 'tampered' WHERE "id" = ${id}
    `).rejects.toThrow('RemoteDesk audit records are append-only')

    await expect(prisma.$executeRaw`
      DELETE FROM "ai_actions" WHERE "id" = ${id}
    `).rejects.toThrow('RemoteDesk audit records are append-only')

    await expect(prisma.aiAction.findUniqueOrThrow({ where: { id } })).resolves.toMatchObject({
      id,
      status: 'original',
    })
  } finally {
    await prisma.$disconnect()
  }
}, 10000)
