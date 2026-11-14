import { generateKeyPairSync, sign } from 'node:crypto'
import { expect, it } from 'vitest'
import type { PrismaClient } from '@remotedesk/database'
import { buildServer } from '../server.js'

it('pairs only with a valid single-use invitation, signature and active grant; revocation blocks reuse', async () => {
  const invitations = new Map<string, any>()
  const identities = new Map<string, any>()
  const audit: any[] = []
  let grantActive = true
  const users: Record<string, any> = { admin: { id: 'admin', role: 'ADMIN', isActive: true }, op: { id: 'op', role: 'OPERATOR', isActive: true } }
  const db: any = {
    user: { findUnique: async ({ where }: any) => users[where.id] ?? null },
    device: { findUnique: async ({ where }: any) => where.id === 'd1' ? { id: 'd1', deletedAt: null } : null },
    deviceGrant: { findUnique: async () => grantActive ? { revokedAt: null } : { revokedAt: new Date() } },
    agentPairing: {
      create: async ({ data }: any) => { invitations.set(data.id, { ...data, consumedAt: null, revokedAt: null }) },
      findUnique: async ({ where }: any) => invitations.get(where.id) ?? null,
      updateMany: async ({ where, data }: any) => {
        const records = [...invitations.values()].filter(v => (where.id ? v.id === where.id : v.deviceId === where.deviceId) && !v.consumedAt && !v.revokedAt && (!where.expiresAt || v.expiresAt > where.expiresAt.gt))
        for (const v of records) Object.assign(v, data)
        return { count: records.length }
      },
    },
    agentIdentity: {
      findUnique: async ({ where }: any) => identities.get(where.deviceId) ?? null,
      upsert: async ({ where, create, update }: any) => identities.set(where.deviceId, identities.has(where.deviceId) ? { ...identities.get(where.deviceId), ...update } : { ...create, revokedAt: null }),
      updateMany: async ({ where, data }: any) => { const v = identities.get(where.deviceId); if (v && !v.revokedAt) Object.assign(v, data); return { count: v ? 1 : 0 } },
    },
    aiAction: { create: async ({ data }: any) => { audit.push(data) } },
    $queryRaw: async () => [{ id: 'd1' }],
  }
  db.$transaction = async (fn: any) => fn(db)
  const app = buildServer({ prisma: db as PrismaClient, logger: false })
  await app.ready()
  try {
    const admin = { authorization: `Bearer ${app.jwt.sign({ sub: 'admin' }, { expiresIn: '15m' })}` }
    const operator = { authorization: `Bearer ${app.jwt.sign({ sub: 'op' }, { expiresIn: '15m' })}` }
    const inviteBody = { deviceId: 'd1', operatorId: 'op' }
    const invite = (headers: Record<string, string>) => app.inject({ method: 'POST', url: '/api/v1/agent-pairing/invitations', headers, payload: inviteBody })
    expect((await invite({})).statusCode).toBe(401)
    expect((await invite(operator)).statusCode).toBe(403)
    grantActive = false
    expect((await invite(admin)).statusCode).toBe(404)
    grantActive = true
    const issued = await invite(admin)
    expect(issued.statusCode).toBe(201)
    expect(issued.headers['cache-control']).toBe('no-store')
    const { invitationId, token } = issued.json()
    expect(invitations.get(invitationId).tokenHash).not.toBe(token)
    const keys = generateKeyPairSync('ed25519')
    const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
    const signature = sign(null, Buffer.from(`remotedesk-pair:v1:${invitationId}:${token}:${publicKey}`), keys.privateKey).toString('base64url')
    const payload = { invitationId, token, publicKey, signature }
    const accept = (body: typeof payload) => app.inject({ method: 'POST', url: '/api/v1/agent-pairing/accept', payload: body })
    expect((await accept({ ...payload, signature: 'A'.repeat(86) })).statusCode).toBe(400)
    const wrongToken = 'B'.repeat(43)
    const wrongSignature = sign(null, Buffer.from(`remotedesk-pair:v1:${invitationId}:${wrongToken}:${publicKey}`), keys.privateKey).toString('base64url')
    expect((await accept({ ...payload, token: wrongToken, signature: wrongSignature })).statusCode).toBe(400)
    grantActive = false
    expect((await accept(payload)).statusCode).toBe(400)
    grantActive = true
    expect((await accept(payload)).statusCode).toBe(200)
    expect((await accept(payload)).statusCode).toBe(400)
    const second = (await invite(admin)).json()
    const secondSignature = sign(null, Buffer.from(`remotedesk-pair:v1:${second.invitationId}:${second.token}:${publicKey}`), keys.privateKey).toString('base64url')
    const secondPayload = { invitationId: second.invitationId, token: second.token, publicKey, signature: secondSignature }
    expect((await accept(secondPayload)).statusCode).toBe(400)
    expect((await app.inject({ method: 'POST', url: '/api/v1/agent-pairing/revoke', headers: admin, payload: { deviceId: 'd1' } })).statusCode).toBe(200)
    expect(identities.get('d1').revokedAt).toBeInstanceOf(Date)
    expect((await accept(secondPayload)).statusCode).toBe(400)
    const expired = await invite(admin)
    const next = expired.json()
    invitations.get(next.invitationId).expiresAt = new Date(0)
    const expiredSignature = sign(null, Buffer.from(`remotedesk-pair:v1:${next.invitationId}:${next.token}:${publicKey}`), keys.privateKey).toString('base64url')
    expect((await accept({ invitationId: next.invitationId, token: next.token, publicKey, signature: expiredSignature })).statusCode).toBe(400)
    expect(audit.map(a => a.action)).toEqual(['agent_pairing:invite', 'agent_pairing:accept', 'agent_pairing:invite', 'agent_pairing:revoke', 'agent_pairing:invite'])
    expect(JSON.stringify(audit)).not.toContain(token)
  } finally { await app.close() }
})
