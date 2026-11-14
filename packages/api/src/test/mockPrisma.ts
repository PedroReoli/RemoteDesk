import type { PrismaClient } from '@remotedesk/database'

/**
 * Isolated In-Memory Prisma Client Double for Fastify Route Testing.
 * Provides authentic ORM state and lifecycle execution without requiring an active PostgreSQL daemon.
 */
export function createMockPrisma(): PrismaClient {
  let counter = 1

  const devices = new Map<string, any>()
  const sessions = new Map<string, any>()
  const events: any[] = []
  const companies = new Map<string, any>()
  const users = new Map<string, any>()

  const mock = {
    device: {
      findFirst: async ({ where }: { where: { id: string } }) => devices.get(where.id) || null,
      findMany: async (args?: { where?: { clientCompanyId?: string; isOnline?: boolean }; orderBy?: any }) => {
        let list = Array.from(devices.values())
        if (args?.where) {
          if (args.where.clientCompanyId) {
            list = list.filter((d) => d.clientCompanyId === args.where!.clientCompanyId)
          }
          if (args.where.isOnline !== undefined) {
            list = list.filter((d) => d.isOnline === args.where!.isOnline)
          }
        }
        return list
      },

      findUnique: async ({ where }: { where: { id: string } }) => {
        return devices.get(where.id) || null
      },

      create: async ({ data }: { data: any }) => {
        const now = new Date()
        const record = {
          ...data,
          targetFps: data.targetFps ?? 30,
          codec: data.codec ?? 'h264',
          scaleFilter: data.scaleFilter ?? 'bilinear',
          isOnline: data.isOnline ?? false,
          lastSeenAt: data.lastSeenAt ?? now,
          createdAt: now,
          updatedAt: now,
        }
        devices.set(data.id, record)
        return record
      },

      update: async ({ where, data }: { where: { id: string }; data: any }) => {
        const existing = devices.get(where.id)
        if (!existing) {
          throw new Error(`Device ${where.id} not found for update`)
        }
        const updated = {
          ...existing,
          ...data,
          updatedAt: new Date(),
        }
        devices.set(where.id, updated)
        return updated
      },
    },

    clientCompany: {
      upsert: async ({ where, update, create }: { where: { id: string }; update: any; create: any }) => {
        const existing = companies.get(where.id)
        if (existing) {
          const updated = { ...existing, ...update }
          companies.set(where.id, updated)
          return updated
        }
        companies.set(where.id, create)
        return create
      },

      findUnique: async ({ where }: { where: { id: string } }) => {
        return companies.get(where.id) || null
      },
    },

    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return users.get(where.id) || null
        return Array.from(users.values()).find((user) => user.email === where.email) || null
      },
      upsert: async ({ where, update, create }: { where: { id: string }; update: any; create: any }) => {
        const existing = users.get(where.id)
        if (existing) {
          const updated = { ...existing, ...update }
          users.set(where.id, updated)
          return updated
        }
        const record = { isActive: true, deletedAt: null, ...create }
        users.set(where.id, record)
        return record
      },
    },

    accessSession: {
      create: async ({ data }: { data: any }) => {
        const sessionId = `sess-${Date.now()}-${counter++}`
        const now = data.startedAt ?? new Date()
        const sessionRecord = {
          id: sessionId,
          deviceId: data.deviceId,
          operatorId: data.operatorId,
          status: data.status ?? 'ACTIVE',
          ipOrigin: data.ipOrigin,
          ipTarget: data.ipTarget,
          startedAt: now,
          endedAt: data.endedAt ?? null,
          createdAt: now,
          updatedAt: now,
        }

        sessions.set(sessionId, sessionRecord)

        if (data.events?.create) {
          const eventRecord = {
            id: `ev-${Date.now()}-${counter++}`,
            sessionId,
            eventType: data.events.create.eventType,
            details: data.events.create.details,
            createdAt: data.events.create.createdAt ?? now,
          }
          events.push(eventRecord)
        }

        return sessionRecord
      },

      findUnique: async ({ where, include }: { where: { id: string }; include?: { events?: any } }) => {
        const session = sessions.get(where.id)
        if (!session) return null

        if (include?.events) {
          const sessionEvents = events
            .filter((e) => e.sessionId === where.id)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          return {
            ...session,
            events: sessionEvents,
          }
        }

        return session
      },

      update: async ({ where, data }: { where: { id: string }; data: any }) => {
        const existing = sessions.get(where.id)
        if (!existing) {
          throw new Error(`Session ${where.id} not found for update`)
        }
        const updated = {
          ...existing,
          ...data,
          updatedAt: new Date(),
        }
        sessions.set(where.id, updated)
        return updated
      },
    },

    sessionEvent: {
      create: async ({ data }: { data: any }) => {
        const eventRecord = {
          id: `ev-${Date.now()}-${counter++}`,
          sessionId: data.sessionId,
          eventType: data.eventType,
          details: data.details,
          createdAt: data.createdAt ?? new Date(),
        }
        events.push(eventRecord)
        return eventRecord
      },
    },

    $transaction: async (fn: (tx: any) => Promise<unknown>) => fn(mock),
    $queryRaw: async (parts: TemplateStringsArray) => parts.join('').includes('operator_password_limits') ? [{ attempts: 1 }] : [],
    $connect: async () => {},
    $disconnect: async () => {},
  }

  return mock as unknown as PrismaClient
}
