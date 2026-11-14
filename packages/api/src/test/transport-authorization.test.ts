import { createHash } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import type { PrismaClient } from '@remotedesk/database'
import { checkTransportPrerequisites, startTransportMonitor, type TransportBinding } from '../services/transport-authorization.js'

it('requires the same approved, unexpired request, operator, device, scope, grant and agent identity', async () => {
  const pairedAt = new Date('2026-01-01')
  const publicKey = 'test-public-key'; const keyHash = createHash('sha256').update(publicKey).digest('hex')
  const identity = { deviceId: 'device', publicKey, pairedAt, expiresAt: new Date('2099-01-01'), revokedAt: null as Date | null }
  const operator = { id: 'operator', isActive: true, deletedAt: null as Date | null, role: 'OPERATOR' }
  const grant = { revokedAt: null as Date | null }
  const request = { id: 'request', deviceId: 'device', operatorId: 'operator', scope: 'VIEW', status: 'APPROVED', expiresAt: new Date('2099-01-01') }
  const db: any = {
    $queryRaw: async () => [],
    device: { findUnique: async ({ where }: any) => where.id === 'device' ? { id: 'device', deletedAt: null } : null },
    user: { findUnique: async ({ where }: any) => where.id === 'operator' ? operator : null },
    deviceGrant: { findUnique: async ({ where }: any) => { const x = where.deviceId_userId_scope; return x.deviceId === 'device' && x.userId === 'operator' && x.scope === 'VIEW' ? grant : null } },
    agentIdentity: { findUnique: async ({ where }: any) => where.deviceId === 'device' ? identity : null },
    agentChallenge: { findUnique: async ({ where }: any) => where.id === 'challenge' ? { deviceId: 'device', keyHash, pairedAt, consumedAt: new Date() } : null },
    sessionRequest: { findUnique: async ({ where }: any) => where.id === 'request' ? request : null },
  }
  db.$transaction = async (fn: any) => fn(db)
  const binding: TransportBinding = { requestId: 'request', scope: 'VIEW', operator: { sub: 'operator', exp: Date.now() / 1000 + 60 },
    agent: { kind: 'agent', sub: 'device', challengeId: 'challenge', keyHash, pairedAt: pairedAt.toISOString(), exp: Date.now() / 1000 + 60 } }
  const check = (input = binding) => checkTransportPrerequisites(db as PrismaClient, input)
  expect(await check()).toBe(true)
  expect(await check({ ...binding, requestId: 'other' })).toBe(false)
  expect(await check({ ...binding, scope: 'CONTROL' })).toBe(false)
  expect(await check({ ...binding, operator: { ...binding.operator, sub: 'other' } })).toBe(false)
  expect(await check({ ...binding, operator: { ...binding.operator, exp: 1 } })).toBe(false)
  request.status = 'PENDING'; expect(await check()).toBe(false); request.status = 'APPROVED'
  request.expiresAt = new Date(0); expect(await check()).toBe(false); request.expiresAt = new Date('2099-01-01')
  grant.revokedAt = new Date(); expect(await check()).toBe(false); grant.revokedAt = null
  identity.revokedAt = new Date(); expect(await check()).toBe(false); identity.revokedAt = null
  operator.isActive = false; expect(await check()).toBe(false)
})

it('closes on revocation, timeout or database failure', async () => {
  vi.useFakeTimers()
  try {
    let allowed = true; const close = vi.fn(); const check = vi.fn(async () => allowed)
    const monitor = await startTransportMonitor(check, close, { intervalMs: 20, timeoutMs: 30 })
    expect(monitor.ready).toBe(true)
    allowed = false
    await vi.advanceTimersByTimeAsync(20)
    expect(close).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(close).toHaveBeenCalledTimes(1)
    const onTimeout = vi.fn()
    const pending = startTransportMonitor(() => new Promise<boolean>(() => {}), onTimeout, { intervalMs: 20, timeoutMs: 30 })
    await vi.advanceTimersByTimeAsync(30)
    expect((await pending).ready).toBe(false)
    expect(onTimeout).toHaveBeenCalledTimes(1)
    const onError = vi.fn()
    expect((await startTransportMonitor(async () => { throw new Error('database failure') }, onError)).ready).toBe(false)
    expect(onError).toHaveBeenCalledTimes(1)
  } finally { vi.useRealTimers() }
})
