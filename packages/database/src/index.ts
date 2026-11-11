import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

export const prisma = globalForPrisma.prisma ?? new PrismaClient()

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}

export { PrismaClient }
export type {
  User,
  ClientCompany,
  Device,
  AccessSession,
  SessionEvent,
  Prisma,
} from '@prisma/client'

export default prisma
