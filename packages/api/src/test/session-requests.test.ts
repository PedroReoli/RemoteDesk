import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import type { PrismaClient } from '@remotedesk/database'
import { buildServer } from '../server.js'

it('records agent decisions without enabling transport and rejects races, expiry and revoked grants', async () => {
  const key = 'paired-public-key'
  const identity = { deviceId: 'd1', publicKey: key, pairedAt: new Date('2026-01-01'), expiresAt: new Date('2099-01-01'), revokedAt: null as Date | null }
  const keyHash = createHash('sha256').update(key).digest('hex')
  const challenge = { id: 'challenge', deviceId: 'd1', keyHash, pairedAt: identity.pairedAt, consumedAt: new Date() }
  let entries = new Map<string, any>(); let idempotency = new Map<string, any>(); let events: any[] = []; let grantActive = true; let controlGrant = false; let otherGrant = false; let failAudit = false
  let gate = Promise.resolve()
  const db: any = {
    device: { findUnique: async ({ where }: any) => where.id === 'd1' ? { id: 'd1', deletedAt: null } : null },
    user: { findUnique: async ({ where }: any) => ['op', 'other'].includes(where.id) ? { id: where.id, role: 'OPERATOR', isActive: true, deletedAt: null } : null },
    agentIdentity: { findUnique: async ({ where }: any) => where.deviceId === 'd1' ? identity : null },
    agentChallenge: { findUnique: async ({ where }: any) => where.id === 'challenge' ? challenge : null },
    deviceGrant: { findUnique: async ({ where }: any) => { const x = where.deviceId_userId_scope; return grantActive && (x.userId === 'op' || (x.userId === 'other' && otherGrant)) && (x.scope === 'VIEW' || (x.scope === 'CONTROL' && controlGrant)) ? { revokedAt: null } : null } },
    $queryRaw: async () => [{ id: 'd1' }],
    $executeRaw: async () => 0,
  }
  function delegates(map: Map<string, any>, log: any[], keys = idempotency) {
    return {
      ...db,
      sessionRequest: {
        create: async ({ data }: any) => { const row = { ...data, status: 'PENDING', createdAt: new Date(), decidedAt: null }; map.set(row.id, row); return { ...row } },
        findFirst: async ({ where }: any) => { const row = map.get(where.id); return row && (!where.deviceId || where.deviceId === row.deviceId) && (!where.operatorId || where.operatorId === row.operatorId) && (!where.scope || where.scope === row.scope) && (!where.status || where.status === row.status) && (!where.expiresAt || row.expiresAt > where.expiresAt.gt) ? { ...row } : null },
        findMany: async ({ where }: any) => [...map.values()].filter(row => row.deviceId === where.deviceId && row.status === where.status && row.expiresAt > where.expiresAt.gt).map(row => ({ ...row })),
        updateMany: async ({ where, data }: any) => { const row = map.get(where.id); if (!row || (where.deviceId && row.deviceId !== where.deviceId) || (where.operatorId && row.operatorId !== where.operatorId) || !where.status.in.includes(row.status) || (where.expiresAt && row.expiresAt <= where.expiresAt.gt)) return { count: 0 }; Object.assign(row, data); return { count: 1 } },
      },
      idempotencyKey: {
        findUnique: async ({ where }: any) => keys.get(where.key) ?? null,
        upsert: async ({ where, create, update }: any) => { keys.set(where.key, keys.has(where.key) ? { ...keys.get(where.key), ...update } : { ...create, createdAt: new Date() }) },
      },
      aiAction: {
        create: async ({ data }: any) => { if (failAudit) throw new Error('audit unavailable'); log.push({ ...data, id: `event-${log.length}`, createdAt: new Date() }) },
        findMany: async ({ where, orderBy, take }: any) => {
          const payloadKey = where.payload.path[0]
          const matched = log.filter(e => e.target === where.target && e.payload?.[payloadKey] === where.payload.equals && where.action.in.includes(e.action))
          if (orderBy?.[0]?.createdAt === 'desc') matched.reverse()
          return matched.slice(0, take).map(({ id, actor, action, payload, createdAt }) => ({ id, actor, action, payload, createdAt }))
        },
      },
    }
  }
  db.sessionRequest = { findFirst: (args: any) => delegates(entries, events).sessionRequest.findFirst(args), findMany: (args: any) => delegates(entries, events).sessionRequest.findMany(args) }
  db.aiAction = { findMany: (args: any) => delegates(entries, events).aiAction.findMany(args) }
  db.$transaction = async (fn: any) => {
    const previous = gate; let release!: () => void; gate = new Promise<void>(resolve => { release = resolve }); await previous
    const draft = structuredClone(entries); const log = structuredClone(events); const keys = structuredClone(idempotency)
    try { const result = await fn(delegates(draft, log, keys)); entries = draft; events = log; idempotency = keys; return result } finally { release() }
  }
  const app = buildServer({ prisma: db as PrismaClient, logger: false }); await app.ready()
  try {
    const operator = { authorization: `Bearer ${app.jwt.sign({ sub: 'op' }, { expiresIn: '15m' })}` }
    const agent = { authorization: `Bearer ${app.jwt.sign({ kind: 'agent', sub: 'd1', challengeId: 'challenge', keyHash, pairedAt: identity.pairedAt.toISOString() }, { expiresIn: '2m' })}` }
    const create = (headers: Record<string, string>, scope = 'VIEW') => app.inject({ method: 'POST', url: '/api/v1/session-requests/', headers, payload: { deviceId: 'd1', scope } })
    const decide = (id: string, decision: string, headers = agent) => app.inject({ method: 'POST', url: `/api/v1/session-requests/${id}/decision`, headers, payload: { decision } })
    expect((await create({})).statusCode).toBe(401)
    expect((await create(operator, 'CONTROL')).statusCode).toBe(403)
    failAudit = true; expect((await create(operator)).statusCode).toBe(500); expect(entries.size).toBe(0); failAudit = false
    const keyed = { ...operator, 'idempotency-key': 'request-key-123456789' }
    const [made, replay] = await Promise.all([create(keyed), create(keyed)])
    expect(made.statusCode).toBe(201); expect(replay.statusCode).toBe(201)
    expect(replay.headers['x-idempotent-replayed']).toBe('true'); expect(replay.json().id).toBe(made.json().id)
    expect(entries.size).toBe(1); expect(events.filter(e => e.action === 'session_request:create')).toHaveLength(1)
    expect((await create({ 'idempotency-key': keyed['idempotency-key'] })).statusCode).toBe(401)
    controlGrant = true; expect((await create(keyed, 'CONTROL')).statusCode).toBe(409); controlGrant = false
    const requestId = made.json().id
    const nativeEvent = (event: string, overrides: Record<string, unknown> = {}, headers = agent, id = requestId) => app.inject({ method: 'POST', url: `/api/v1/session-requests/${id}/native-events`, headers, payload: { sessionId: 's'.repeat(43), event, displayId: 0, controlEnabled: false, ...overrides } })
    expect((await app.inject({ url: '/api/v1/session-requests/pending', headers: operator })).statusCode).toBe(401)
    expect((await app.inject({ url: '/api/v1/session-requests/pending', headers: agent })).json()).toHaveLength(1)
    expect((await decide(requestId, 'APPROVE', operator)).statusCode).toBe(401)
    grantActive = false; expect((await decide(requestId, 'APPROVE')).statusCode).toBe(403); grantActive = true
    grantActive = false; expect((await create(keyed)).statusCode).toBe(403); grantActive = true
    failAudit = true; expect((await decide(requestId, 'APPROVE')).statusCode).toBe(500); expect(entries.get(requestId).status).toBe('PENDING'); failAudit = false
    const race = await Promise.all([decide(requestId, 'APPROVE'), decide(requestId, 'DENY')])
    expect(race.map(r => r.statusCode).sort()).toEqual([200, 409])
    expect(entries.get(requestId).status).toBe('APPROVED')
    expect((await nativeEvent('MEDIA_STARTED', {}, operator)).statusCode).toBe(401)
    const beforeAbortedLifecycle = events.length
    const abortedRequest = (await create(operator)).json().id
    expect((await decide(abortedRequest, 'APPROVE')).statusCode).toBe(200)
    const abortedBody = { sessionId: 'a'.repeat(43) }
    expect((await nativeEvent('MEDIA_STOPPED', abortedBody, agent, abortedRequest)).json()).toEqual({ recorded: true, replayed: false, resolution: 'NOT_STARTED' })
    expect((await nativeEvent('MEDIA_STOPPED', abortedBody, agent, abortedRequest)).json()).toEqual({ recorded: true, replayed: true, resolution: 'NOT_STARTED' })
    expect((await nativeEvent('MEDIA_STARTED', abortedBody, agent, abortedRequest)).statusCode).toBe(409)
    expect((await nativeEvent('MEDIA_STARTED', { sessionId: 'b'.repeat(43) }, agent, abortedRequest)).statusCode).toBe(409)
    expect((await decide(abortedRequest, 'REVOKE')).statusCode).toBe(200)
    events.splice(beforeAbortedLifecycle)
    expect((await nativeEvent('MEDIA_STARTED', { controlEnabled: true })).statusCode).toBe(403)
    expect((await nativeEvent('MEDIA_STARTED')).json()).toEqual({ recorded: true, replayed: false, resolution: 'STARTED' })
    expect((await nativeEvent('MEDIA_STARTED')).json()).toEqual({ recorded: true, replayed: true, resolution: 'STARTED' })
    expect((await nativeEvent('MEDIA_STARTED', { sessionId: 'z'.repeat(43) })).statusCode).toBe(409)
    expect((await create(keyed)).statusCode).toBe(409)
    expect((await app.inject({ method: 'POST', url: `/api/v1/session-requests/mine/${requestId}/revoke`, headers: operator })).json().status).toBe('REVOKED')
    expect((await nativeEvent('MEDIA_STOPPED')).json()).toEqual({ recorded: true, replayed: false, resolution: 'STOPPED' })
    expect((await nativeEvent('MEDIA_STOPPED')).json()).toEqual({ recorded: true, replayed: true, resolution: 'STOPPED' })
    expect((await decide(requestId, 'APPROVE')).statusCode).toBe(409)
    events.push(
      { id: 'opened', actor: 'op', action: 'transport:opened', target: 'd1', payload: { requestId }, createdAt: new Date() },
      { id: 'handshake', actor: 'op', action: 'transport:handshake', target: 'd1', payload: { requestId }, createdAt: new Date() },
      { id: 'closed', actor: 'op', action: 'transport:closed', target: 'd1', payload: { requestId, reason: 'peer_disconnected' }, createdAt: new Date() },
    )
    const audit = await app.inject({ url: `/api/v1/session-requests/mine/${requestId}/audit`, headers: operator })
    expect(audit.statusCode).toBe(200); expect(audit.headers['cache-control']).toBe('no-store')
    expect(audit.json().map((event: any) => event.action)).toEqual(['session_request:create', 'session_request:approved', 'native:media_started', 'session_request:revoked', 'native:media_stopped', 'transport:opened', 'transport:handshake', 'transport:closed'])
    expect(audit.json().at(-1)).toMatchObject({ action: 'transport:closed', reason: 'peer_disconnected' })
    const normalHistorySize = events.length
    for (let index = 0; index < 105; index++) events.push({ id: `repeat-${index.toString().padStart(3, '0')}`, actor: 'op', action: 'transport:closed', target: 'd1', payload: { requestId, reason: 'peer_disconnected' }, createdAt: new Date(Date.now() + index + 1) })
    const recentAudit = await app.inject({ url: `/api/v1/session-requests/mine/${requestId}/audit`, headers: operator })
    expect(recentAudit.json()).toHaveLength(100)
    expect(recentAudit.json()[0].id).toBe('repeat-005')
    expect(recentAudit.json().at(-1).id).toBe('repeat-104')
    events.splice(normalHistorySize)
    const other = { authorization: `Bearer ${app.jwt.sign({ sub: 'other' }, { expiresIn: '15m' })}` }
    expect((await app.inject({ url: `/api/v1/session-requests/mine/${requestId}/audit`, headers: other })).statusCode).toBe(404)
    expect((await app.inject({ url: `/api/v1/session-requests/mine/${requestId}/audit` })).statusCode).toBe(401)
    const expired = (await create(operator)).json().id; entries.get(expired).expiresAt = new Date(0)
    expect((await decide(expired, 'APPROVE')).statusCode).toBe(409)
    expect((await app.inject({ url: `/api/v1/session-requests/mine/${expired}`, headers: operator })).json().status).toBe('EXPIRED')
    const another = (await create(operator)).json().id; identity.revokedAt = new Date()
    expect((await decide(another, 'APPROVE')).statusCode).toBe(401)
    identity.revokedAt = null; controlGrant = true
    const beforeControlEvents = events.length
    const controlRequest = (await create(operator, 'CONTROL')).json().id
    expect((await decide(controlRequest, 'APPROVE')).statusCode).toBe(200)
    const controlBody = { sessionId: 'c'.repeat(43), controlEnabled: true }
    const partialSessionId = 'p'.repeat(43)
    events.push({ id: 'partial-native-test', actor: 'agent:d1', action: 'native:media_started', target: 'd1', payload: { requestId: controlRequest, sessionId: partialSessionId, displayId: 0, controlEnabled: true }, createdAt: new Date() })
    expect((await nativeEvent('MEDIA_STOPPED', { sessionId: partialSessionId, controlEnabled: true }, agent, controlRequest)).statusCode).toBe(409)
    events.pop()
    const terminalOnlySessionId = 't'.repeat(43)
    const terminalOnlyPayload = { requestId: controlRequest, sessionId: terminalOnlySessionId, displayId: 0, controlEnabled: true }
    events.push(
      { id: 'terminal-only-input-test', actor: 'agent:d1', action: 'native:input_disabled', target: 'd1', payload: terminalOnlyPayload, createdAt: new Date() },
      { id: 'terminal-only-media-test', actor: 'agent:d1', action: 'native:media_stopped', target: 'd1', payload: terminalOnlyPayload, createdAt: new Date() },
    )
    expect((await nativeEvent('MEDIA_STOPPED', { sessionId: terminalOnlySessionId, controlEnabled: true }, agent, controlRequest)).statusCode).toBe(409)
    events.splice(-2)
    expect((await nativeEvent('MEDIA_STARTED', controlBody, agent, controlRequest)).statusCode).toBe(200)
    expect((await nativeEvent('MEDIA_STOPPED', controlBody, agent, controlRequest)).statusCode).toBe(200)
    const controlAudit = await app.inject({ url: `/api/v1/session-requests/mine/${controlRequest}/audit`, headers: operator })
    expect(controlAudit.json().map((event: any) => event.action)).toEqual(['session_request:create', 'session_request:approved', 'native:media_started', 'native:input_enabled', 'native:input_disabled', 'native:media_stopped'])
    events.splice(beforeControlEvents); controlGrant = false
    expect(events.map(e => e.action)).toEqual(['session_request:create', 'session_request:approved', 'native:media_started', 'session_request:revoked', 'native:media_stopped', 'transport:opened', 'transport:handshake', 'transport:closed', 'session_request:create', 'session_request:create'])
    otherGrant = true
    const otherWithSameKey = await create({ ...other, 'idempotency-key': keyed['idempotency-key'] })
    expect(otherWithSameKey.statusCode).toBe(201); expect(otherWithSameKey.json().id).not.toBe(requestId)
    expect((await app.inject({ method: 'POST', url: '/api/v1/sessions', headers: operator, payload: { deviceId: 'd1', operatorId: 'op', ipOrigin: '1', ipTarget: '2' } })).statusCode).toBe(503)
  } finally { await app.close() }
})
