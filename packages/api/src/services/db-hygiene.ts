import type { PrismaClient } from '@remotedesk/database'

export interface HygieneStats {
  idempotencyKeys: number
  transportNonces: number
  agentChallenges: number
}

/**
 * Prunes expired nonces, temporary authentication challenges and idempotency keys past TTL.
 * Safe to execute periodically or during maintenance.
 */
export async function pruneExpiredDatabaseRecords(db: PrismaClient): Promise<HygieneStats> {
  const [keysDeleted, noncesDeleted, challengesDeleted] = await Promise.all([
    db.$executeRaw`DELETE FROM idempotency_keys WHERE created_at < NOW() - INTERVAL '24 hours'`,
    db.$executeRaw`DELETE FROM transport_nonces WHERE "expiresAt" < CURRENT_TIMESTAMP`,
    db.$executeRaw`DELETE FROM agent_challenges WHERE "expiresAt" < NOW() - INTERVAL '1 hour'`,
  ])

  return {
    idempotencyKeys: Number(keysDeleted),
    transportNonces: Number(noncesDeleted),
    agentChallenges: Number(challengesDeleted),
  }
}
