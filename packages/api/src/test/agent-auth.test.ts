import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { expect, it } from 'vitest'
import type { PrismaClient } from '@remotedesk/database'
import { buildServer } from '../server.js'

it('authenticates a paired key with one-use challenges and rejects replay, expiration and revocation', async () => {
  const keys = generateKeyPairSync('ed25519')
  const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
  const identity = { deviceId: 'd1', publicKey, pairedAt: new Date('2026-01-01'), expiresAt: new Date('2099-01-01'), revokedAt: null as Date | null }
  const challenges = new Map<string, any>()
  for (let i = 0; i < 101; i++) challenges.set(`old-${i}`, { id: `old-${i}`, deviceId: 'd1', consumedAt: new Date(), expiresAt: new Date(Date.now() - 600_000) })
  challenges.set('retained', { id: 'retained', deviceId: 'd1', consumedAt: new Date(), expiresAt: new Date(Date.now() - 120_000) })
  const audit: any[] = []
  const db: any = {
    device: { findUnique: async ({ where }: any) => where.id === 'd1' ? { id: 'd1', deletedAt: null } : null },
    user: { findUnique: async ({ where }: any) => where.id === 'd1' ? { id: 'd1', isActive: true, role: 'ADMIN', deletedAt: null } : null },
    agentIdentity: { findUnique: async ({ where }: any) => where.deviceId === 'd1' ? identity : null },
    agentChallenge: {
      count: async ({ where }: any) => [...challenges.values()].filter(c => c.deviceId === where.deviceId && !c.consumedAt && c.expiresAt > where.expiresAt.gt).length,
      create: async ({ data }: any) => { challenges.set(data.id, { ...data, consumedAt: null }) },
      findUnique: async ({ where }: any) => where.proofHash ? [...challenges.values()].find(c => c.proofHash === where.proofHash) ?? null : challenges.get(where.id) ?? null,
      updateMany: async ({ where, data }: any) => { const c = challenges.get(where.id); if (!c || c.consumedAt || c.expiresAt <= where.expiresAt.gt) return { count: 0 }; Object.assign(c, data); return { count: 1 } },
    },
    aiAction: { create: async ({ data }: any) => { audit.push(data) } },
    $queryRaw: async () => [{ id: 'd1' }],
    $executeRaw: async (_strings: unknown, cutoff: Date) => { let count = 0; for (const [id, c] of challenges) { if (count < 100 && c.expiresAt < cutoff) { challenges.delete(id); count++ } } return count },
  }
  db.$transaction = async (fn: any) => fn(db)
  const app = buildServer({ prisma: db as PrismaClient, logger: false })
  await app.ready()
  try {
    const issueBody = (deviceId = 'd1', pair = keys, timestamp = Date.now()) => {
      const clientNonce = randomBytes(32).toString('base64url')
      const signature = sign(null, Buffer.from(`remotedesk-agent-challenge:v1:${deviceId}:${timestamp}:${clientNonce}`), pair.privateKey).toString('base64url')
      return { deviceId, timestamp, clientNonce, signature }
    }
    const sendIssue = (payload: ReturnType<typeof issueBody>) => app.inject({ method: 'POST', url: '/api/v1/agent-auth/challenge', payload })
    const issue = (deviceId = 'd1') => sendIssue(issueBody(deviceId))
    const verifyBody = (c: any, pair = keys) => ({ deviceId: 'd1', challengeId: c.challengeId, nonce: c.nonce,
      signature: sign(null, Buffer.from(`remotedesk-agent-auth:v1:d1:${c.challengeId}:${c.nonce}`), pair.privateKey).toString('base64url') })
    const verifyRequest = (payload: any) => app.inject({ method: 'POST', url: '/api/v1/agent-auth/verify', payload })
    expect((await issue('missing')).statusCode).toBe(401)
    expect((await sendIssue(issueBody('d1', generateKeyPairSync('ed25519')))).statusCode).toBe(401)
    expect((await sendIssue(issueBody('d1', keys, Date.now() - 31_000))).statusCode).toBe(401)
    expect((await sendIssue(issueBody('d1', keys, Date.now() + 31_000))).statusCode).toBe(401)
    const request = issueBody(); const issued = await sendIssue(request); expect(issued.statusCode).toBe(200)
    expect([...challenges.keys()].filter(id => id.startsWith('old-'))).toHaveLength(1)
    expect(challenges.has('retained')).toBe(true)
    expect((await sendIssue(request)).statusCode).toBe(401)
    expect(issued.headers['cache-control']).toBe('no-store')
    const c = issued.json(); const body = verifyBody(c)
    expect(challenges.get(c.challengeId).nonceHash).not.toBe(c.nonce)
    expect((await verifyRequest(verifyBody(c, generateKeyPairSync('ed25519')))).statusCode).toBe(401)
    expect((await verifyRequest({ ...body, deviceId: 'other' })).statusCode).toBe(401)
    expect((await verifyRequest({ ...body, nonce: 'A'.repeat(43) })).statusCode).toBe(401)
    const verified = await verifyRequest(body); expect(verified.statusCode).toBe(200)
    expect(verified.headers['cache-control']).toBe('no-store')
    expect((await verifyRequest(body)).statusCode).toBe(401)
    const headers = { authorization: `Bearer ${verified.json().accessToken}` }
    expect((await app.inject({ url: '/api/v1/agent-auth/me', headers })).statusCode).toBe(200)
    // Device ID collides with an admin user: agent JWT must never become a user JWT.
    expect((await app.inject({ url: '/api/v1/devices', headers })).statusCode).toBe(401)
    identity.revokedAt = new Date()
    expect((await app.inject({ url: '/api/v1/agent-auth/me', headers })).statusCode).toBe(401)
    expect((await issue()).statusCode).toBe(401)
    identity.revokedAt = null
    identity.pairedAt = new Date('2026-01-02')
    expect((await app.inject({ url: '/api/v1/agent-auth/me', headers })).statusCode).toBe(401)
    const expired = (await issue()).json(); challenges.get(expired.challengeId).expiresAt = new Date(0)
    expect((await verifyRequest(verifyBody(expired))).statusCode).toBe(401)
    const pending = (await issue()).json()
    expect((await issue()).statusCode).toBe(200)
    expect((await issue()).statusCode).toBe(200)
    expect((await issue()).statusCode).toBe(429)
    identity.expiresAt = new Date(0)
    expect((await verifyRequest(verifyBody(pending))).statusCode).toBe(401)
    expect(audit.map(a => a.action)).toEqual(['agent_auth:verified'])
    expect(JSON.stringify(audit)).not.toContain(c.nonce)
  } finally { await app.close() }
})
