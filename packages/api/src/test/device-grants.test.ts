import { expect, it } from 'vitest'
import type { PrismaClient } from '@remotedesk/database'
import { buildServer } from '../server.js'

it('requires an active administrator and records grants and revocations atomically', async () => {
  const users: Record<string, { id: string; role: 'ADMIN' | 'OPERATOR'; isActive: boolean; deletedAt: null }> = {
    admin: { id: 'admin', role: 'ADMIN', isActive: true, deletedAt: null },
    operator: { id: 'operator', role: 'OPERATOR', isActive: true, deletedAt: null },
  }
  const grants = new Map<string, boolean>()
  const audits: string[] = []
  let failAudit = false
  const db = {
    user: { findUnique: async ({ where }: { where: { id: string } }) => users[where.id] ?? null },
    device: { findUnique: async ({ where }: { where: { id: string } }) => where.id === 'd1' ? { id: 'd1', deletedAt: null } : null },
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      const draft = new Map(grants)
      const entries: string[] = []
      const keyOf = (v: { deviceId: string; userId: string; scope: string }) => `${v.deviceId}:${v.userId}:${v.scope}`
      const tx = { user: db.user, device: db.device,
        sessionRequest: { updateManyAndReturn: async () => [] },
        deviceGrant: {
          upsert: async ({ create }: { create: { deviceId: string; userId: string; scope: string } }) => { draft.set(keyOf(create), true) },
          updateMany: async ({ where }: { where: { deviceId: string; userId: string; scope: string } }) => {
            const k = keyOf(where); if (!draft.get(k)) return { count: 0 }; draft.set(k, false); return { count: 1 }
          },
        },
        aiAction: { create: async ({ data }: { data: { actor: string; action: string } }) => {
          if (failAudit) throw new Error('audit unavailable')
          entries.push(`${data.actor}:${data.action}`)
        } },
      }
      const result = await work(tx)
      grants.clear(); for (const [k, v] of draft) grants.set(k, v)
      audits.push(...entries)
      return result
    },
  } as unknown as PrismaClient
  const app = buildServer({ prisma: db, logger: false })
  await app.ready()
  try {
    const admin = { authorization: `Bearer ${app.jwt.sign({ sub: 'admin' }, { expiresIn: '15m' })}` }
    const operator = { authorization: `Bearer ${app.jwt.sign({ sub: 'operator' }, { expiresIn: '15m' })}` }
    const payload = { deviceId: 'd1', userId: 'operator', scope: 'CONTROL' }
    const post = (action: string, headers: Record<string, string>, data: typeof payload = payload) => app.inject({ method: 'POST', url: `/api/v1/device-access/${action}`, headers, payload: data })
    expect((await post('grant', {})).statusCode).toBe(401)
    expect((await post('grant', operator)).statusCode).toBe(403)
    expect((await post('grant', { 'x-test-role': 'ADMIN' })).statusCode).toBe(403)
    expect((await post('grant', admin, { ...payload, scope: 'ALL' })).statusCode).toBe(400)
    expect((await post('grant', admin, { ...payload, deviceId: 'other' })).statusCode).toBe(404)
    failAudit = true
    expect((await post('grant', admin)).statusCode).toBe(500)
    expect(grants.size).toBe(0)
    failAudit = false
    expect((await post('grant', admin)).statusCode).toBe(200)
    expect(grants.get('d1:operator:CONTROL')).toBe(true)
    expect((await post('revoke', admin)).statusCode).toBe(200)
    expect(grants.get('d1:operator:CONTROL')).toBe(false)
    expect((await post('revoke', admin)).statusCode).toBe(404)
    expect(audits).toEqual(['admin:device_access:grant', 'admin:device_access:revoke'])
    users.admin.isActive = false
    expect((await post('grant', admin)).statusCode).toBe(401)
  } finally { await app.close() }
})
