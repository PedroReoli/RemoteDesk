import pkg from '@prisma/client'

const { PrismaClient } = pkg
const prisma = new PrismaClient()
async function main() {
  for (const [name, description] of [['ADMIN', 'Administrador'], ['OPERATOR', 'Operador'], ['CLIENT_VIEWER', 'Cliente']] as const) {
    await prisma.role.upsert({ where: { name }, update: {}, create: { name, description } })
  }
  console.log('Pap?is b?sicos dispon?veis; nenhuma conta criada.')
}
main().catch((error) => { console.error(error); process.exitCode = 1 }).finally(() => prisma.$disconnect())
