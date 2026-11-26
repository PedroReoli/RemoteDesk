import type { FastifyRequest, FastifyReply } from 'fastify'
import { prisma as defaultPrisma, type PrismaClient } from '@remotedesk/database'

export type Role = 'ADMIN' | 'OPERATOR' | 'CLIENT_VIEWER'

const RANK: Record<Role, number> = { CLIENT_VIEWER: 1, OPERATOR: 2, ADMIN: 3 }

export function requireRole(min: Role, db: PrismaClient = defaultPrisma) {
  return async function (request: FastifyRequest, reply: FastifyReply) {
    const url = request.url || ''
    // Public endpoints
    if (
      url === '/' ||
      url === '/healthz' || url === '/health' || url === '/readyz' ||
      url.startsWith('/docs') || url.startsWith('/openapi')
    ) return
    let role: Role | null = null
    let verifiedJwt = false
    try {
      await request.jwtVerify()
      verifiedJwt = true
    } catch { /* No verified account JWT; the API-key path may still apply. */ }
    const claims = (request as unknown as { user?: { sub?: unknown; exp?: unknown; kind?: unknown } }).user
    if (verifiedJwt && claims?.kind !== 'agent' && typeof claims?.exp === 'number' && typeof claims.sub === 'string' && claims.sub) {
      const user = await db.user.findUnique({ where: { id: claims.sub } })
      if (user?.isActive && !user.deletedAt) {
        ;(request as unknown as { user: unknown }).user = { sub: user.id, role: user.role }
        role = user.role
      }
    }
    // MCP API-key alternative
    if (!role) {
      const apiKey = request.headers['x-api-key'] as string | undefined
      const allowed = (process.env.MCP_API_KEYS || process.env.API_KEYS || '')
        .split(',').map((s) => s.trim()).filter(Boolean)
      if (apiKey && allowed.includes(apiKey)) {
        ;(request as unknown as { user?: unknown }).user = { role: 'OPERATOR', apiKey: true }
        role = 'OPERATOR'
      }
    }
    if (!role) {
      return reply.status(401).send({ error: 'Unauthorized', code: 'UNAUTHORIZED' })
    }
    if (RANK[role] < RANK[min]) {
      return reply.status(403).send({ error: 'Forbidden', code: 'FORBIDDEN', required: min })
    }
  }
}
