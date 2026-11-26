import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import type { PrismaClient } from '@remotedesk/database'
import { buildServer } from '../server.js'

describe('session request access and fail-closed legacy operations', () => {
  let app: FastifyInstance
  let op: Record<string, string>; let other: Record<string, string>; let viewer: Record<string, string>
  const entries = new Map<string, any>(); const events: any[] = []
  beforeEach(async () => {
    entries.clear(); events.length = 0
    const db: any = {
      user: { findUnique: async ({ where }: any) => ['op', 'other', 'viewer'].includes(where.id) ? { id: where.id, role: where.id === 'viewer' ? 'CLIENT_VIEWER' : 'OPERATOR', isActive: true, deletedAt: null } : null },
      device: { findUnique: async ({ where }: any) => where.id === 'd1' ? { id: 'd1', deletedAt: null } : null },
      agentIdentity: { findUnique: async () => ({ revokedAt: null, expiresAt: new Date('2099-01-01') }) },
      deviceGrant: { findUnique: async ({ where }: any) => { const k = where.deviceId_userId_scope; return k.deviceId === 'd1' && k.userId === 'op' && k.scope === 'VIEW' ? { revokedAt: null } : null } },
      sessionRequest: {
        create: async ({ data }: any) => { const row = { ...data, status: 'PENDING', createdAt: new Date(), decidedAt: null }; entries.set(row.id, row); return row },
        findFirst: async ({ where }: any) => { const row = entries.get(where.id); return row && (!where.operatorId || row.operatorId === where.operatorId) ? row : null },
      },
      aiAction: {
        create: async ({ data }: any) => { events.push({ ...data, id: 'e' + events.length, createdAt: new Date() }) },
        findMany: async ({ where }: any) => events.filter(e => e.target === where.target && e.payload.requestId === where.payload.equals).map(({ id, actor, action, createdAt }) => ({ id, actor, action, createdAt })),
      },
      $queryRaw: async () => [],
    }
    db.$transaction = async (fn: any) => fn(db)
    app = buildServer({ prisma: db as PrismaClient, logger: false }); await app.ready()
    const token = (sub: string) => ({ authorization: 'Bearer ' + app.jwt.sign({ sub }, { expiresIn: '15m' }) })
    op = token('op'); other = token('other'); viewer = token('viewer')
  })
  afterEach(async () => { await app.close() })
  const payload = { deviceId: 'd1', scope: 'VIEW' }
  const request = (headers: Record<string, string> = op, body: unknown = payload) => app.inject({ method: 'POST', url: '/api/v1/session-requests/', headers, payload: body as any })

  it('requires authentication to request consent', async () => { expect((await request({})).statusCode).toBe(401) })
  it('rejects a viewer attempting to request access', async () => { expect((await request(viewer)).statusCode).toBe(403) })
  it('rejects test-role without an authenticated user identity', async () => { expect((await request({ 'x-test-role': 'OPERATOR' })).statusCode).toBe(401) })
  it('validates the requested scope', async () => { expect((await request(op, { deviceId: 'd1', scope: 'INVALID' })).statusCode).toBe(400) })
  it('denies an operator without a device grant', async () => { expect((await request(other)).statusCode).toBe(403) })
  it('derives operator identity from JWT even if the body claims another operator', async () => {
    const res = await request(op, { ...payload, operatorId: 'other' })
    expect(res.statusCode).toBe(201); expect(res.json().operatorId).toBe('op'); expect(res.json().status).toBe('PENDING')
  })
  it('exposes request audit only to its owner', async () => {
    const requestId = (await request()).json().id
    expect((await app.inject({ url: '/api/v1/session-requests/mine/' + requestId + '/audit', headers: other })).statusCode).toBe(404)
    const audit = await app.inject({ url: '/api/v1/session-requests/mine/' + requestId + '/audit', headers: op })
    expect(audit.statusCode).toBe(200); expect(audit.json().map((event: any) => event.action)).toEqual(['session_request:create'])
  })
  it('keeps legacy session creation blocked even with a valid operator', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/sessions', headers: op, payload: { deviceId: 'd1', operatorId: 'other', ipOrigin: '1', ipTarget: '2' } })
    expect(res.statusCode).toBe(503); expect(res.json().code).toBe('REMOTE_ACCESS_UNAVAILABLE')
  })
  it('keeps legacy audit write blocked', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/sessions/audit', headers: op, payload: { sessionId: 's', deviceId: 'd1', operatorId: 'op', eventType: 'CONNECTED', ipOrigin: '1', ipTarget: '2' } })
    expect(res.statusCode).toBe(503)
  })
  it('keeps legacy session termination blocked', async () => { expect((await app.inject({ method: 'PATCH', url: '/api/v1/sessions/s/end', headers: op })).statusCode).toBe(503) })
  it('keeps legacy session audit reads blocked', async () => { expect((await app.inject({ url: '/api/v1/sessions/s/audit', headers: op })).statusCode).toBe(503) })
})
