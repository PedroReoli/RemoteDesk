import { createHash, randomBytes } from 'node:crypto'
import type { Prisma } from '@remotedesk/database'

type Transaction = Prisma.TransactionClient
function digest(nonce: string): string {
  const raw = Buffer.from(nonce, 'base64url')
  if (raw.length !== 32 || raw.toString('base64url') !== nonce) throw new Error('Invalid transport nonce')
  return createHash('sha256').update(raw).digest('hex')
}

/** Must run inside the same transaction as authorization; never expose before commit. */
export async function issueTransportNonce(tx: Transaction, requestId: string, expiresAt: Date): Promise<string> {
  if (!requestId || !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now() || expiresAt.getTime() > Date.now() + 120_000) throw new Error('Invalid nonce expiry')
  const nonce = randomBytes(32).toString('base64url')
  await tx.$executeRaw`INSERT INTO transport_nonces ("nonceHash", "requestId", "expiresAt") VALUES (${digest(nonce)}, ${requestId}, ${expiresAt})`
  return nonce
}

/** Invoke only after verifying both signatures, with authorization locks held until commit. */
export async function consumeTransportNonce(tx: Transaction, requestId: string, nonce: string): Promise<boolean> {
  const hash = digest(nonce)
  const changed = await tx.$executeRaw`UPDATE transport_nonces SET "consumedAt" = CURRENT_TIMESTAMP WHERE "nonceHash" = ${hash} AND "requestId" = ${requestId} AND "consumedAt" IS NULL AND "expiresAt" > CURRENT_TIMESTAMP`
  return changed === 1
}
