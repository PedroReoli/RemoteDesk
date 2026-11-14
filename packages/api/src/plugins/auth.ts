import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import jwt from '@fastify/jwt'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'

export type Role = 'ADMIN' | 'OPERATOR' | 'CLIENT_VIEWER'

const RANK: Record<Role, number> = { CLIENT_VIEWER: 1, OPERATOR: 2, ADMIN: 3 }

export function roleFromRequest(request: FastifyRequest): Role | null {
  const user = (request as unknown as { user?: { role?: string } }).user
  const r = String(user?.role || '').toUpperCase()
  if (r === 'ADMIN' || r === 'OPERATOR' || r === 'CLIENT_VIEWER') return r as Role
  // Test helper: VITEST / NODE_ENV=test accepts x-test-role header
  if (process.env.VITEST || process.env.NODE_ENV === 'test') {
    const t = String(request.headers['x-test-role'] || '').toUpperCase()
    if (t === 'ADMIN' || t === 'OPERATOR' || t === 'CLIENT_VIEWER') return t as Role
  }
  return null
}

export function requireRole(min: Role, db: PrismaClient = defaultPrisma) {
  return async function (request: FastifyRequest, reply: FastifyReply) {
    const url = request.url || ''
    // Public endpoints
    if (
      url === '/healthz' || url === '/health' || url === '/readyz' ||
      url.startsWith('/docs') || url.startsWith('/openapi')
    ) return
    // Authenticate: JWT verify, or test-role header in test env
    let authenticated = false
    let verifiedJwt = false
    try {
      await request.jwtVerify()
      verifiedJwt = true
    } catch {
      authenticated = false
    }
    const claims = (request as unknown as { user?: { sub?: unknown; exp?: unknown; kind?: unknown } }).user
    if (verifiedJwt && claims?.kind !== 'agent' && typeof claims?.exp === 'number' && typeof claims.sub === 'string' && claims.sub) {
      const user = await db.user.findUnique({ where: { id: claims.sub } })
      if (user?.isActive && !user.deletedAt) {
        ;(request as unknown as { user: unknown }).user = { sub: user.id, role: user.role }
        authenticated = true
      }
    }
    if (!authenticated && (process.env.VITEST || process.env.NODE_ENV === 'test')) {
      const t = String(request.headers['x-test-role'] || '')
      authenticated = Boolean(t)
    }
    // MCP API-key alternative
    if (!authenticated) {
      const apiKey = request.headers['x-api-key'] as string | undefined
      const allowed = (process.env.MCP_API_KEYS || process.env.API_KEYS || '')
        .split(',').map((s) => s.trim()).filter(Boolean)
      if (apiKey && allowed.includes(apiKey)) {
        ;(request as unknown as { user?: unknown }).user = { role: 'OPERATOR', apiKey: true }
        authenticated = true
      }
    }
    if (!authenticated) {
      return reply.status(401).send({ error: 'Unauthorized', code: 'UNAUTHORIZED' })
    }
    const role = roleFromRequest(request)
    if (!role || RANK[role] < RANK[min]) {
      return reply.status(403).send({ error: 'Forbidden', code: 'FORBIDDEN', required: min })
    }
  }
}

export async function authPlugin(app: FastifyInstance) {
  const secret = process.env.JWT_SECRET || (process.env.NODE_ENV === 'production' ? '' : 'remotedesk-dev-secret-change-me')
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET is required in production')
  }
  await app.register(jwt, { secret: secret || 'remotedesk-dev-secret-change-me' })
  app.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify()
    } catch {
      if (process.env.VITEST || process.env.NODE_ENV === 'test') {
        if (request.headers['x-test-role']) return
      }
      const apiKey = request.headers['x-api-key'] as string | undefined
      const allowed = (process.env.MCP_API_KEYS || process.env.API_KEYS || '')
        .split(',').map((s) => s.trim()).filter(Boolean)
      if (apiKey && allowed.includes(apiKey)) return
      return reply.status(401).send({ error: 'Unauthorized', code: 'UNAUTHORIZED' })
    }
  })
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>
  }
}
