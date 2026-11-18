import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { PrismaClient } from '../generated/client/index.js'

const prisma = new PrismaClient()
try {
  const snapshot = async () => ({
    roles: await prisma.role.findMany({ orderBy: { name: 'asc' } }),
    users: await prisma.user.count(),
    companies: await prisma.clientCompany.count(),
  })
  const before = await snapshot()
  assert.deepEqual(before.roles.map((role) => role.name), ['ADMIN', 'CLIENT_VIEWER', 'OPERATOR'])
  assert.equal(before.users, 0)
  assert.equal(before.companies, 0)
  execFileSync(process.execPath, ['prisma/seed/seed.ts'], { stdio: 'inherit' })
  assert.deepEqual(await snapshot(), before, 'Seed changed data on second execution')
  console.log('Seed idempotence verified')
} finally {
  await prisma.$disconnect()
}
