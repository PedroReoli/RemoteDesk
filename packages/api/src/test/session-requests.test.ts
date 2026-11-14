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
        findMany: async ({ where }: any) => log.filter(e => e.target === where.target && e.payload?.requestId === where.payload.equals && where.action.in.includes(e.action)).map(({ id, actor, action, createdAt }) => ({ id, actor, action, createdAt })),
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
    expect((await app.inject({ url: '/api/v1/session-requests/pending', headers: operator })).statusCode).toBe(401)
    expect((await app.inject({ url: '/api/v1/session-requests/pending', headers: agent })).json()).toHaveLength(1)
    expect((await decide(requestId, 'APPROVE', operator)).statusCode).toBe(401)
    grantActive = false; expect((await decide(requestId, 'APPROVE')).statusCode).toBe(403); grantActive = true
    grantActive = false; expect((await create(keyed)).statusCode).toBe(403); grantActive = true
    failAudit = true; expect((await decide(requestId, 'APPROVE')).statusCode).toBe(500); expect(entries.get(requestId).status).toBe('PENDING'); failAudit = false
    const race = await Promise.all([decide(requestId, 'APPROVE'), decide(requestId, 'DENY')])
    expect(race.map(r => r.statusCode).sort()).toEqual([200, 409])
    expect(entries.get(requestId).status).toBe('APPROVED')
    expect((await create(keyed)).statusCode).toBe(409)
    expect((await app.inject({ method: 'POST', url: `/api/v1/session-requests/mine/${requestId}/revoke`, headers: operator })).json().status).toBe('REVOKED')
    expect((await decide(requestId, 'APPROVE')).statusCode).toBe(409)
    const audit = await app.inject({ url: `/api/v1/session-requests/mine/${requestId}/audit`, headers: operator })
    expect(audit.statusCode).toBe(200); expect(audit.headers['cache-control']).toBe('no-store')
    expect(audit.json().map((event: any) => event.action)).toEqual(['session_request:create', 'session_request:approved', 'session_request:revoked'])
    const other = { authorization: `Bearer ${app.jwt.sign({ sub: 'other' }, { expiresIn: '15m' })}` }
    expect((await app.inject({ url: `/api/v1/session-requests/mine/${requestId}/audit`, headers: other })).statusCode).toBe(404)
    expect((await app.inject({ url: `/api/v1/session-requests/mine/${requestId}/audit` })).statusCode).toBe(401)
    const expired = (await create(operator)).json().id; entries.get(expired).expiresAt = new Date(0)
    expect((await decide(expired, 'APPROVE')).statusCode).toBe(409)
    expect((await app.inject({ url: `/api/v1/session-requests/mine/${expired}`, headers: operator })).json().status).toBe('EXPIRED')
    const another = (await create(operator)).json().id; identity.revokedAt = new Date()
    expect((await decide(another, 'APPROVE')).statusCode).toBe(401)
    expect(events.map(e => e.action)).toEqual(['session_request:create', 'session_request:approved', 'session_request:revoked', 'session_request:create', 'session_request:create'])
    identity.revokedAt = null; otherGrant = true
    const otherWithSameKey = await create({ ...other, 'idempotency-key': keyed['idempotency-key'] })
    expect(otherWithSameKey.statusCode).toBe(201); expect(otherWithSameKey.json().id).not.toBe(requestId)
    expect((await app.inject({ method: 'POST', url: '/api/v1/sessions', headers: operator, payload: { deviceId: 'd1', operatorId: 'op', ipOrigin: '1', ipTarget: '2' } })).statusCode).toBe(503)
  } finally { await app.close() }
})
