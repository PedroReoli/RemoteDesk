import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto'
import { expect, it } from 'vitest'
import { PrismaClient, type Prisma } from '@remotedesk/database'
import { buildServer } from '../server.js'
import { checkTransportPrerequisites, type TransportBinding } from '../services/transport-authorization.js'

import { getConfiguredPostgresTestUrl } from './postgres-test-url.js'

const url = getConfiguredPostgresTestUrl()
it.skipIf(!url)('PostgreSQL: accountless codes, atomic consumption, host consent, scoped recurring trust and revocation rollback', async () => {
  const prisma = new PrismaClient({ datasources: { db: { url } } })
  let failAudit = false
  const db = new Proxy(prisma, { get(target, property) {
    if (property === '$transaction') return (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => target.$transaction(tx => callback(new Proxy(tx, { get(t, key) {
      if (key === 'aiAction') return new Proxy(t.aiAction, { get(delegate, operation) {
        if (operation === 'create') return (args: Prisma.AiActionCreateArgs) => {
          if (failAudit && args.data.action === 'support:revoked') throw new Error('Injected audit failure')
          return delegate.create(args)
        }
        return Reflect.get(delegate, operation)
      } })
      return Reflect.get(t, key)
    } })))
    const value = Reflect.get(target, property); return typeof value === 'function' ? value.bind(target) : value
  } })
  const app = buildServer({ prisma: db, logger: false }); await app.ready()
  try {
    const key = generateKeyPairSync('ed25519')
    const publicKey = key.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
    const timestamp = Date.now(); const nonce = randomBytes(32).toString('base64url'); const hostname = 'Support test'
    const signature = sign(null, Buffer.from(JSON.stringify(['remotedesk-host:v1', publicKey, timestamp, nonce, hostname])), key.privateKey).toString('base64url')
    const enroll = (override = {}) => app.inject({ method: 'POST', url: '/api/v1/support/enroll', payload: { publicKey, timestamp, nonce, hostname, signature, ...override } })
    expect((await enroll({ hostname: 'Tampered' })).statusCode).toBe(403)
    expect((await enroll({ timestamp: timestamp - 60000 })).statusCode).toBe(403)
    const enrolled = await enroll(); expect(enrolled.statusCode).toBe(200)
    const deviceId: string = enrolled.json().deviceId
    const paired = await prisma.agentIdentity.findUniqueOrThrow({ where: { deviceId } })
    expect((await enroll()).statusCode).toBe(200)
    expect((await prisma.agentIdentity.findUniqueOrThrow({ where: { deviceId } })).pairedAt).toEqual(paired.pairedAt)
    expect((await prisma.device.findUniqueOrThrow({ where: { id: deviceId } })).clientCompanyId).toBeNull()
    const authTimestamp = Date.now(); const clientNonce = randomBytes(32).toString('base64url')
    const challenge = await app.inject({ method: 'POST', url: '/api/v1/agent-auth/challenge', payload: { deviceId, timestamp: authTimestamp, clientNonce,
      signature: sign(null, Buffer.from(`remotedesk-agent-challenge:v1:${deviceId}:${authTimestamp}:${clientNonce}`), key.privateKey).toString('base64url') } })
    expect(challenge.statusCode).toBe(200)
    const c = challenge.json()
    const verified = await app.inject({ method: 'POST', url: '/api/v1/agent-auth/verify', payload: { deviceId, challengeId: c.challengeId, nonce: c.nonce,
      signature: sign(null, Buffer.from(`remotedesk-agent-auth:v1:${deviceId}:${c.challengeId}:${c.nonce}`), key.privateKey).toString('base64url') } })
    expect(verified.statusCode).toBe(200)
    const agent = { authorization: `Bearer ${verified.json().accessToken}` }
    const agentClaims = app.jwt.verify<TransportBinding['agent']>(verified.json().accessToken)
    const operators = await Promise.all([0, 1].map(async i => {
      const account = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: `Test operator ${i}`, passwordHash: 'unusable-test-fixture', role: 'OPERATOR' } })
      const pair = generateKeyPairSync('ed25519'); const publicKey = pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
      await prisma.operatorIdentity.create({ data: { userId: account.id, publicKey } })
      const token = app.jwt.sign({ sub: account.id }, { expiresIn: '15m' })
      return { id: account.id, publicKey, token, headers: { authorization: `Bearer ${token}` } }
    }))
    const create = async (mode = 'ONCE', scope = 'VIEW', acknowledged = false, clientVersion?: string) => {
      const code = `RD1.${publicKey}.${randomBytes(16).toString('base64url')}`
      const response = await app.inject({ method: 'POST', url: '/api/v1/support/host/codes', headers: agent, payload: { code, mode, scope, acknowledged, clientVersion } })
      return { code, response, id: response.json().id as string }
    }
    const once = await create(); expect(once.response.statusCode).toBe(201)
    expect(once.response.json().code).toBeUndefined(); expect(once.response.json().tokenHash).toBeUndefined()
    const redeem = (code: string, index: number) => app.inject({ method: 'POST', url: '/api/v1/support/redeem', headers: operators[index].headers, payload: { code } })
    expect((await app.inject({ method: 'POST', url: '/api/v1/support/redeem', payload: { code: once.code } })).statusCode).toBe(401)
    const consumed = await Promise.all([redeem(once.code, 0), redeem(once.code, 1)])
    expect(consumed.map(r => r.statusCode).sort()).toEqual([201, 403])
    const winner = consumed[0].statusCode === 201 ? 0 : 1; const loser = 1 - winner
    const entry = consumed[winner].json().request
    expect(entry.scope).toBe('VIEW'); expect(entry.status).toBe('PENDING')
    expect(await prisma.deviceGrant.count({ where: { deviceId } })).toBe(0)
    expect((await redeem(once.code, winner)).statusCode).toBe(403)
    expect((await app.inject({ method: 'POST', url: '/api/v1/session-requests/', headers: operators[winner].headers, payload: { deviceId, scope: 'CONTROL' } })).statusCode).toBe(403)
    const binding: TransportBinding = { requestId: entry.id, agent: agentClaims, operator: { sub: operators[winner].id, exp: Math.floor(Date.now() / 1000) + 900 }, scope: 'VIEW' }
    expect(await checkTransportPrerequisites(prisma, binding)).toBe(false)
    const decide = (id: string, decision = 'APPROVE') => app.inject({ method: 'POST', url: `/api/v1/session-requests/${id}/decision`, headers: agent, payload: { decision } })
    const approved = await decide(entry.id)
    expect(approved.statusCode).toBe(200)
    expect(approved.json()).toMatchObject({ id: entry.id, status: 'APPROVED', expiresAt: entry.expiresAt })
    const diagnosticUrl = `/api/v1/admin/diagnostics/requests/${entry.id}`
    expect((await app.inject({ url: diagnosticUrl })).statusCode).toBe(401)
    expect((await app.inject({ url: diagnosticUrl, headers: agent })).statusCode).toBe(401)
    expect((await app.inject({ url: diagnosticUrl, headers: operators[winner].headers })).statusCode).toBe(403)
    const admin = await prisma.user.create({ data: {
      email: `${randomUUID()}@example.invalid`, name: 'Test administrator', passwordHash: 'unusable-test-fixture', role: 'ADMIN',
    } })
    const adminHeaders = { authorization: `Bearer ${app.jwt.sign({ sub: admin.id }, { expiresIn: '15m' })}` }
    const diagnostic = await app.inject({ url: diagnosticUrl, headers: adminHeaders })
    expect(diagnostic.statusCode).toBe(200)
    expect(diagnostic.headers['cache-control']).toBe('no-store')
    expect(diagnostic.json()).toMatchObject({ requestId: entry.id, status: 'APPROVED', scope: 'VIEW' })
    const events = diagnostic.json().events as Array<Record<string, unknown>>
    expect(events.map(event => event.action)).toEqual(['session_request:create', 'session_request:approved'])
    expect(events.every(event => !('actor' in event) && !('payload' in event))).toBe(true)
    expect(await prisma.aiAction.count({ where: { actor: admin.id, action: 'diagnostics:read', correlationId: entry.id } })).toBe(1)
    expect(await checkTransportPrerequisites(prisma, binding)).toBe(true)
    expect((await app.inject({ method: 'GET', url: `/api/v1/session-requests/mine/${entry.id}`, headers: operators[loser].headers })).statusCode).toBe(404)
    const revoke = (id: string) => app.inject({ method: 'POST', url: `/api/v1/support/host/codes/${id}/revoke`, headers: agent })
    failAudit = true; expect((await revoke(once.id)).statusCode).toBe(500); failAudit = false
    expect((await prisma.supportCode.findUniqueOrThrow({ where: { id: once.id } })).revokedAt).toBeNull()
    expect(await checkTransportPrerequisites(prisma, binding)).toBe(true)
    expect((await revoke(once.id)).statusCode).toBe(200)
    expect(await checkTransportPrerequisites(prisma, binding)).toBe(false)
    expect((await create('RECURRING')).response.statusCode).toBe(403)
    const recurring = await create('RECURRING', 'CONTROL', true); expect(recurring.response.statusCode).toBe(201)
    const recurringResult = await redeem(recurring.code, winner); expect(recurringResult.statusCode).toBe(201)
    const recurringRequest = recurringResult.json().request.id
    const list = () => app.inject({ method: 'GET', url: '/api/v1/support/connections', headers: operators[winner].headers })
    expect((await list()).json()).toHaveLength(0)
    const peer = await app.inject({ method: 'GET', url: `/api/v1/support/host/requests/${recurringRequest}/peer`, headers: agent })
    expect(peer.json().operatorName).toBe(`Test operator ${winner}`); expect(peer.json().recurringPending).toBe(true)
    expect((await decide(recurringRequest)).statusCode).toBe(200)
    expect((await list()).json()).toHaveLength(1)
    expect((await prisma.supportCode.findUniqueOrThrow({ where: { id: recurring.id } })).expiresAt).toBeNull()
    expect((await redeem(recurring.code, loser)).statusCode).toBe(403)
    const requestAgain = (index: number) => app.inject({ method: 'POST', url: `/api/v1/support/connections/${recurring.id}/request`, headers: operators[index].headers })
    expect((await requestAgain(loser)).statusCode).toBe(403)
    expect((await requestAgain(winner)).statusCode).toBe(403) // existing active request
    expect((await app.inject({ method: 'POST', url: `/api/v1/session-requests/mine/${recurringRequest}/revoke`, headers: operators[winner].headers })).statusCode).toBe(200)
    const next = await requestAgain(winner); expect(next.statusCode).toBe(201); expect(next.json().request.status).toBe('PENDING')
    expect(next.json().request.scope).toBe('CONTROL')
    expect((await revoke(recurring.id)).statusCode).toBe(200); expect((await requestAgain(winner)).statusCode).toBe(403)
    const expired = await create(); await prisma.supportCode.update({ where: { id: expired.id }, data: { expiresAt: new Date(0) } })
    expect((await redeem(expired.code, winner)).statusCode).toBe(403)
    const versioned = await create('ONCE', 'VIEW', false, '0.1.1')
    expect((await create('ONCE', 'VIEW', false, '0.1.2')).response.statusCode).toBe(201)
    const mismatched = await app.inject({ method: 'POST', url: '/api/v1/support/redeem', headers: operators[winner].headers, payload: { code: versioned.code, clientVersion: '0.1.2' } })
    expect(mismatched.statusCode).toBe(403); expect(mismatched.json().code).toBe('VERSION_MISMATCH')
    const snapshot = await app.inject({ method: 'GET', url: '/api/v1/support/host', headers: agent })
    expect(snapshot.statusCode).toBe(200); expect(snapshot.body.includes(once.code)).toBe(false); expect(snapshot.body.includes('tokenHash')).toBe(false)
    await prisma.agentIdentity.update({ where: { deviceId }, data: { revokedAt: new Date() } })
    expect((await enroll()).statusCode).toBe(403)
  } finally { await app.close(); await prisma.$disconnect() }
}, 60000)
