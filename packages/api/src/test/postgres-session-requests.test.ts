import { createHash, randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { PrismaClient } from '@remotedesk/database'
import { buildServer } from '../server.js'

const url = process.env.REMOTEDESK_TEST_DATABASE_URL
const safe = url && new URL(url).hostname === '127.0.0.1' && new URL(url).pathname === '/remotedesk_validation'
it.skipIf(!safe)('PostgreSQL session request concurrency and audit rollback', async () => {
  const prisma = new PrismaClient({ datasources: { db: { url } } })
  let failAction = ''
  const db = new Proxy(prisma, { get(target, property) {
    if (property === '$transaction') return (callback: any) => target.$transaction(async tx => callback(new Proxy(tx, { get(t, key) {
      if (key === 'aiAction') return new Proxy(t.aiAction, { get(delegate, op) {
        if (op === 'create') return (args: any) => { if (args.data.action === failAction) throw new Error('injected audit failure'); return delegate.create(args) }
        return Reflect.get(delegate, op)
      } })
      return Reflect.get(t, key)
    } })))
    const value = Reflect.get(target, property); return typeof value === 'function' ? value.bind(target) : value
  } })
  const app = buildServer({ prisma: db, logger: false }); await app.ready()
  try {
    const id = randomUUID(); const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'initial@example.invalid' } })
    const company = await prisma.clientCompany.create({ data: { cnpj: id, corporateName: 'test', tradeName: 'test' } })
    await prisma.device.create({ data: { id, clientCompanyId: company.id, hostname: 'test', osName: 'test', osVersion: 'test', publicKeyEd25519: id } })
    await prisma.deviceGrant.create({ data: { deviceId: id, userId: admin.id, scope: 'VIEW' } })
    const keyHash = createHash('sha256').update(id).digest('hex'); const pairedAt = new Date(); const challengeId = randomUUID()
    await prisma.agentIdentity.create({ data: { deviceId: id, publicKey: id, pairedAt, expiresAt: new Date(Date.now()+3600000) } })
    await prisma.agentChallenge.create({ data: { id: challengeId, deviceId: id, nonceHash: randomUUID(), keyHash, pairedAt, expiresAt: new Date(Date.now()+60000), consumedAt: new Date() } })
    const operator = { authorization: 'Bearer ' + app.jwt.sign({ sub: admin.id }, { expiresIn: '15m' }) }
    const agent = { authorization: 'Bearer ' + app.jwt.sign({ kind: 'agent', sub: id, challengeId, keyHash, pairedAt: pairedAt.toISOString() }, { expiresIn: '2m' }) }
    const create = (scope = 'VIEW') => app.inject({ method: 'POST', url: '/api/v1/session-requests/', headers: operator, payload: { deviceId: id, scope } })
    const decide = (reqId: string, decision: string) => app.inject({ method: 'POST', url: '/api/v1/session-requests/' + reqId + '/decision', headers: agent, payload: { decision } })
    const revoke = (reqId: string) => app.inject({ method: 'POST', url: '/api/v1/session-requests/mine/' + reqId + '/revoke', headers: operator })
    failAction = 'session_request:create'; expect((await create()).statusCode).toBe(500); expect(await prisma.sessionRequest.count({ where: { deviceId: id } })).toBe(0); failAction = ''
    const creations = await Promise.all([create(), create()]); expect(creations.map(r => r.statusCode)).toEqual([201,201]); const reqId = creations[0].json().id
    failAction = 'session_request:approved'; expect((await decide(reqId, 'APPROVE')).statusCode).toBe(500); expect((await prisma.sessionRequest.findUniqueOrThrow({ where: { id: reqId } })).status).toBe('PENDING'); failAction = ''
    const outcomes = await Promise.all([decide(reqId, 'APPROVE'), decide(reqId, 'DENY')]); expect(outcomes.map(r => r.statusCode).sort()).toEqual([200,409])
    const entry = await prisma.sessionRequest.findUniqueOrThrow({ where: { id: reqId } }); expect(['APPROVED', 'DENIED']).toContain(entry.status)
    const revokeId = creations[1].json().id
    failAction = 'session_request:revoked'; expect((await revoke(revokeId)).statusCode).toBe(500); expect((await prisma.sessionRequest.findUniqueOrThrow({ where: { id: revokeId } })).status).toBe('PENDING'); failAction = ''
    const race = await Promise.all([decide(revokeId, 'APPROVE'), revoke(revokeId)])
    expect([200,409]).toContain(race[0].statusCode); expect(race[1].statusCode).toBe(200)
    expect((await prisma.sessionRequest.findUniqueOrThrow({ where: { id: revokeId } })).status).toBe('REVOKED')
    const agentRevokeId = (await create()).json().id
    failAction = 'session_request:revoked'; expect((await decide(agentRevokeId, 'REVOKE')).statusCode).toBe(500); expect((await prisma.sessionRequest.findUniqueOrThrow({ where: { id: agentRevokeId } })).status).toBe('PENDING'); failAction = ''
    expect((await decide(agentRevokeId, 'REVOKE')).statusCode).toBe(200)
    expect((await prisma.sessionRequest.findUniqueOrThrow({ where: { id: agentRevokeId } })).status).toBe('REVOKED')
    expect(await prisma.aiAction.count({ where: { target: id, action: 'session_request:create' } })).toBe(3)
    const idemKey = randomUUID(); const idemHeaders = { ...operator, 'idempotency-key': idemKey }
    const keyedCreate = (scope = 'VIEW') => app.inject({ method: 'POST', url: '/api/v1/session-requests/', headers: idemHeaders, payload: { deviceId: id, scope } })
    const before = await prisma.sessionRequest.count({ where: { deviceId: id } })
    failAction = 'session_request:create'; expect((await keyedCreate()).statusCode).toBe(500); failAction = ''
    expect(await prisma.sessionRequest.count({ where: { deviceId: id } })).toBe(before)
    const [first, replay] = await Promise.all([keyedCreate(), keyedCreate()])
    expect([first.statusCode, replay.statusCode]).toEqual([201, 201]); expect(first.json().id).toBe(replay.json().id)
    expect([first.headers['x-idempotent-replayed'], replay.headers['x-idempotent-replayed']].filter(Boolean)).toEqual(['true'])
    expect(await prisma.sessionRequest.count({ where: { deviceId: id } })).toBe(before + 1)
    await prisma.deviceGrant.create({ data: { deviceId: id, userId: admin.id, scope: 'CONTROL' } })
    expect((await keyedCreate('CONTROL')).statusCode).toBe(409)
    const audit = await app.inject({ url: `/api/v1/session-requests/mine/${first.json().id}/audit`, headers: operator })
    expect(audit.statusCode).toBe(200); expect(audit.json().map((event: any) => event.action)).toEqual(['session_request:create'])
    const stranger = await prisma.user.create({ data: { email: `${randomUUID()}@example.invalid`, name: 'test', role: 'OPERATOR', passwordHash: 'unused' } })
    const strangerAuth = { authorization: 'Bearer ' + app.jwt.sign({ sub: stranger.id }, { expiresIn: '15m' }) }
    expect((await app.inject({ url: `/api/v1/session-requests/mine/${first.json().id}/audit`, headers: strangerAuth })).statusCode).toBe(404)
    await prisma.deviceGrant.create({ data: { deviceId: id, userId: stranger.id, scope: 'VIEW' } })
    const other = await app.inject({ method: 'POST', url: '/api/v1/session-requests/', headers: { ...strangerAuth, 'idempotency-key': idemKey }, payload: { deviceId: id, scope: 'VIEW' } })
    expect(other.statusCode).toBe(201); expect(other.json().id).not.toBe(first.json().id)
    const grantPayload = { deviceId: id, userId: admin.id, scope: 'VIEW' }
    const grantAction = (action: 'grant' | 'revoke') => app.inject({
      method: 'POST', url: '/api/v1/device-access/' + action, headers: operator, payload: grantPayload,
    })
    const pending = (await create()).json().id
    const approved = first.json().id
    expect((await decide(approved, 'APPROVE')).statusCode).toBe(200)
    const nativeSessionId = 'n'.repeat(43)
    const nativeEvent = (event: 'MEDIA_STARTED' | 'MEDIA_STOPPED', requestId = approved, sessionId = nativeSessionId, controlEnabled = false) => app.inject({ method: 'POST', url: `/api/v1/session-requests/${requestId}/native-events`, headers: agent, payload: { sessionId, event, displayId: 0, controlEnabled } })
    const abortedRequest = (await create()).json().id
    expect((await decide(abortedRequest, 'APPROVE')).statusCode).toBe(200)
    const abortedSessionId = 'a'.repeat(43)
    failAction = 'native:media_aborted'; expect((await nativeEvent('MEDIA_STOPPED', abortedRequest, abortedSessionId)).statusCode).toBe(500); failAction = ''
    expect(await prisma.aiAction.count({ where: { action: 'native:media_aborted', target: id } })).toBe(0)
    const nativeAborts = await Promise.all([nativeEvent('MEDIA_STOPPED', abortedRequest, abortedSessionId), nativeEvent('MEDIA_STOPPED', abortedRequest, abortedSessionId)])
    expect(nativeAborts.map(result => result.json().resolution)).toEqual(['NOT_STARTED', 'NOT_STARTED'])
    expect(await prisma.aiAction.count({ where: { action: 'native:media_aborted', target: id } })).toBe(1)
    expect((await nativeEvent('MEDIA_STARTED', abortedRequest, abortedSessionId)).statusCode).toBe(409)
    expect((await nativeEvent('MEDIA_STARTED', abortedRequest, 'b'.repeat(43))).statusCode).toBe(409)
    expect((await decide(abortedRequest, 'REVOKE')).statusCode).toBe(200)
    failAction = 'native:media_started'; expect((await nativeEvent('MEDIA_STARTED')).statusCode).toBe(500); failAction = ''
    expect(await prisma.aiAction.count({ where: { action: 'native:media_started', target: id } })).toBe(0)
    const nativeStarts = await Promise.all([nativeEvent('MEDIA_STARTED'), nativeEvent('MEDIA_STARTED')])
    expect(nativeStarts.map(result => result.statusCode)).toEqual([200, 200])
    expect(await prisma.aiAction.count({ where: { action: 'native:media_started', target: id } })).toBe(1)
    expect((await nativeEvent('MEDIA_STARTED', approved, 'z'.repeat(43))).statusCode).toBe(409)
    failAction = 'device_access:revoke'
    expect((await grantAction('revoke')).statusCode).toBe(500)
    expect((await prisma.sessionRequest.findUniqueOrThrow({ where: { id: approved } })).status).toBe('APPROVED')
    failAction = ''
    expect((await grantAction('revoke')).statusCode).toBe(200)
    const nativeStops = await Promise.all([nativeEvent('MEDIA_STOPPED'), nativeEvent('MEDIA_STOPPED')])
    expect(nativeStops.map(result => result.statusCode)).toEqual([200, 200])
    expect(await prisma.aiAction.count({ where: { action: 'native:media_stopped', target: id } })).toBe(1)
    const controlRequest = (await create('CONTROL')).json().id
    expect((await decide(controlRequest, 'APPROVE')).statusCode).toBe(200)
    const controlSessionId = 'c'.repeat(43)
    expect((await nativeEvent('MEDIA_STARTED', controlRequest, controlSessionId, true)).statusCode).toBe(200)
    expect((await nativeEvent('MEDIA_STOPPED', controlRequest, controlSessionId, true)).statusCode).toBe(200)
    expect(await prisma.aiAction.count({ where: { action: 'native:input_enabled', target: id } })).toBe(1)
    expect(await prisma.aiAction.count({ where: { action: 'native:input_disabled', target: id } })).toBe(1)
    expect((await keyedCreate()).statusCode).toBe(403)
    expect((await grantAction('grant')).statusCode).toBe(200)
    for (const requestId of [pending, approved]) {
      expect((await prisma.sessionRequest.findUniqueOrThrow({ where: { id: requestId } })).status).toBe('REVOKED')
      const history = await app.inject({ url: `/api/v1/session-requests/mine/${requestId}/audit`, headers: operator })
      expect(history.json()).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'session_request:revoked' })]))
    }
    expect((await prisma.sessionRequest.findUniqueOrThrow({ where: { id: other.json().id } })).status).toBe('PENDING')
    const catalog = (headers: Record<string, string>, path = '/') => app.inject({ url: '/api/v1/devices' + path, headers })
    expect((await catalog(strangerAuth)).json().map((device: { id: string }) => device.id)).toEqual([id])
    expect((await catalog(strangerAuth, '/' + id)).statusCode).toBe(200)
    await prisma.deviceGrant.updateMany({ where: { deviceId: id, userId: stranger.id }, data: { revokedAt: new Date() } })
    expect((await catalog(strangerAuth)).json()).toEqual([])
    expect((await catalog(strangerAuth, '/' + id)).statusCode).toBe(404)
    expect((await catalog(operator, '/' + id)).statusCode).toBe(200)
    const statusUrl = '/api/v1/devices/' + id + '/heartbeat'
    expect((await app.inject({ method: 'POST', url: statusUrl, headers: strangerAuth })).statusCode).toBe(403)
    expect((await app.inject({ method: 'POST', url: statusUrl, headers: operator })).statusCode).toBe(200)
  } finally { await app.close(); await prisma.$disconnect() }
}, 30000)
