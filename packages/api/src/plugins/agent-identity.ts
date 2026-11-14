import { createHash } from 'node:crypto'
import type { Prisma } from '@remotedesk/database'
import type { FastifyRequest } from 'fastify'

export type AgentClaims = { kind: 'agent'; sub: string; challengeId: string; pairedAt: string; keyHash: string; exp: number }
export async function readAgentClaims(request: FastifyRequest): Promise<AgentClaims | null> {
  try { await request.jwtVerify() } catch { return null }
  const c = (request as unknown as { user?: Record<string, unknown> }).user
  if (!c || c.kind !== 'agent' || typeof c.sub !== 'string' || typeof c.challengeId !== 'string' || typeof c.pairedAt !== 'string' || typeof c.keyHash !== 'string' || typeof c.exp !== 'number' || c.exp * 1000 <= Date.now()) return null
  return c as AgentClaims
}
export async function isAgentValid(db: Prisma.TransactionClient, c: AgentClaims): Promise<boolean> {
  if (c.exp * 1000 <= Date.now()) return false
  const [device, identity, challenge] = await Promise.all([
    db.device.findUnique({ where: { id: c.sub } }), db.agentIdentity.findUnique({ where: { deviceId: c.sub } }), db.agentChallenge.findUnique({ where: { id: c.challengeId } }),
  ])
  return Boolean(c.exp * 1000 > Date.now() && device && !device.deletedAt && identity && !identity.revokedAt && identity.expiresAt > new Date() && identity.pairedAt.toISOString() === c.pairedAt && createHash('sha256').update(identity.publicKey).digest('hex') === c.keyHash && challenge && challenge.consumedAt && challenge.deviceId === c.sub && challenge.keyHash === c.keyHash && challenge.pairedAt.toISOString() === c.pairedAt)
}
