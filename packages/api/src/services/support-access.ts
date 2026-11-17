import { createHash, createPublicKey, verify } from 'node:crypto'
import type { Prisma } from '@remotedesk/database'

export const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export const hostDeviceId = (publicKey: string) => `rd-${digest(publicKey).slice(0, 32)}`

export function verifyHostProof(publicKey: string, signature: string, transcript: unknown[]): boolean {
  try {
    const raw = Buffer.from(publicKey, 'base64url'); const sig = Buffer.from(signature, 'base64url')
    const key = createPublicKey({ key: raw, format: 'der', type: 'spki' })
    return raw.toString('base64url') === publicKey && sig.toString('base64url') === signature && sig.length === 64 &&
      key.asymmetricKeyType === 'ed25519' && verify(null, Buffer.from(JSON.stringify(transcript)), key, sig)
  } catch { return false }
}

export function parseSupportCode(value: string): { publicKey: string; hash: string } | null {
  // The shared code embeds the host key: the operator does not trust an API-supplied replacement.
  const match = /^RD1\.([A-Za-z0-9_-]{59})\.([A-Za-z0-9_-]{22})$/.exec(value)
  if (!match || Buffer.from(match[2], 'base64url').toString('base64url') !== match[2]) return null
  try {
    const raw = Buffer.from(match[1], 'base64url')
    if (raw.toString('base64url') !== match[1] || createPublicKey({ key: raw, format: 'der', type: 'spki' }).asymmetricKeyType !== 'ed25519') return null
    return { publicKey: match[1], hash: digest(value) }
  } catch { return null }
}

export async function sessionAccess(tx: Prisma.TransactionClient, entry: {
  deviceId: string; operatorId: string; scope: string; supportCodeId?: string | null
}): Promise<boolean> {
  if (!entry.supportCodeId) {
    const grant = await tx.deviceGrant.findUnique({ where: { deviceId_userId_scope: { deviceId: entry.deviceId, userId: entry.operatorId, scope: entry.scope } } })
    return Boolean(grant && !grant.revokedAt)
  }
  const code = await tx.supportCode.findUnique({ where: { id: entry.supportCodeId } })
  if (!code || code.revokedAt || !code.consumedAt || code.deviceId !== entry.deviceId || code.operatorId !== entry.operatorId ||
    code.scope !== entry.scope || (code.expiresAt && code.expiresAt <= new Date())) return false
  const identity = await tx.operatorIdentity.findUnique({ where: { userId: entry.operatorId } })
  return Boolean(identity && !identity.revokedAt && identity.publicKey === code.operatorKey)
}
