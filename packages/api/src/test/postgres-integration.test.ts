import { generateKeyPairSync, sign, randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { PrismaClient } from '@remotedesk/database'
import { buildServer } from '../server.js'

const url = process.env.REMOTEDESK_TEST_DATABASE_URL
const safe = url && new URL(url).hostname === '127.0.0.1' && new URL(url).pathname === '/remotedesk_validation'

it.skipIf(!safe)('real PostgreSQL: login, audit rollback, grant and single-use pairing races', async () => {
  const prisma = new PrismaClient({ datasources: { db: { url } } })
  let failAudit = false
  const db = new Proxy(prisma, { get(target, property) {
    if (property === '$transaction') return (callback: any) => target.$transaction(async tx => callback(new Proxy(tx, { get(t, key) {
      if (key === 'aiAction' && failAudit) return { create: async () => { throw new Error('injected audit failure') } }
      return Reflect.get(t, key)
    } })))
    const value = Reflect.get(target, property); return typeof value === 'function' ? value.bind(target) : value
  } })
  const app = buildServer({ prisma: db, logger: false }); await app.ready()
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'initial@example.invalid' } })
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: admin.email, password: 'temporary-test-password-for-db' } })
    expect(login.statusCode).toBe(200)
    const headers = { authorization: 'Bearer ' + login.json().accessToken }
    const suffix = randomUUID(); const user = await prisma.user.create({ data: { email: suffix + '@example.invalid', name: 'test', passwordHash: 'unusable-test-only', role: 'OPERATOR' } })
    const company = await prisma.clientCompany.create({ data: { cnpj: suffix, corporateName: 'test', tradeName: 'test' } })
    const device = await prisma.device.create({ data: { id: suffix, clientCompanyId: company.id, hostname: 'test', osName: 'test', osVersion: 'test', publicKeyEd25519: suffix } })
    const grant = { deviceId: device.id, userId: user.id, scope: 'VIEW' }
    const requestGrant = () => app.inject({ method: 'POST', url: '/api/v1/device-access/grant', headers, payload: grant })
    failAudit = true; expect((await requestGrant()).statusCode).toBe(500); failAudit = false
    expect(await prisma.deviceGrant.count({ where: grant })).toBe(0)
    expect((await requestGrant()).statusCode).toBe(200)
    const issued = await app.inject({ method: 'POST', url: '/api/v1/agent-pairing/invitations', headers, payload: { deviceId: device.id, operatorId: user.id } })
    expect(issued.statusCode).toBe(201)
    const { invitationId, token } = issued.json(); const keys = generateKeyPairSync('ed25519')
    const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
    const signature = sign(null, Buffer.from(`remotedesk-pair:v1:${invitationId}:${token}:${publicKey}`), keys.privateKey).toString('base64url')
    const payload = { invitationId, token, publicKey, signature }
    failAudit = true; expect((await app.inject({ method: 'POST', url: '/api/v1/agent-pairing/accept', payload })).statusCode).toBe(500); failAudit = false
    expect((await prisma.agentPairing.findUniqueOrThrow({ where: { id: invitationId } })).consumedAt).toBeNull()
    expect(await prisma.agentIdentity.findUnique({ where: { deviceId: device.id } })).toBeNull()
    const results = await Promise.all([0,1].map(() => app.inject({ method: 'POST', url: '/api/v1/agent-pairing/accept', payload })))
    expect(results.map(r => r.statusCode).sort()).toEqual([200,400])
    expect(await prisma.agentIdentity.count({ where: { deviceId: device.id } })).toBe(1)
    const revoke = () => app.inject({ method: 'POST', url: '/api/v1/device-access/revoke', headers, payload: grant })
    const revoked = await Promise.all([revoke(), revoke()])
    expect(revoked.map(r => r.statusCode).sort()).toEqual([200,404])
    expect((await prisma.deviceGrant.findUniqueOrThrow({ where: { deviceId_userId_scope: grant } })).revokedAt).not.toBeNull()
  } finally { await app.close(); await prisma.$disconnect() }
}, 20000)


it.skipIf(!safe)('PostgreSQL serializes grant revocation against pairing in both lock orders', async () => {
  const prisma = new PrismaClient({ datasources: { db: { url } } })
  let holdAction = ''; let afterLock = () => {}; let unlock = () => {}; let attempted = () => {}
  let locked = Promise.resolve(); let release = Promise.resolve(); let competing = Promise.resolve()
  const arm = (action: string) => {
    holdAction = action
    locked = new Promise<void>(resolve => { afterLock = resolve })
    release = new Promise<void>(resolve => { unlock = resolve })
    competing = new Promise<void>(resolve => { attempted = resolve })
  }
  const db = new Proxy(prisma, { get(target, property) {
    if (property === '$transaction') return (callback: any) => target.$transaction(async tx => callback(new Proxy(tx, { get(t, key) {
      if (key === 'aiAction') return new Proxy(t.aiAction, { get(delegate, op) {
        if (op === 'create') return async (args: any) => { if (args.data.action === holdAction) { afterLock(); await release }; return delegate.create(args) }
        return Reflect.get(delegate, op)
      } })
      if (key === 'deviceGrant' && holdAction === 'agent_pairing:accept') return new Proxy(t.deviceGrant, { get(delegate, op) {
        if (op === 'updateMany') return (...args: any[]) => { attempted(); return (delegate.updateMany as any)(...args) }
        return Reflect.get(delegate, op)
      } })
      if (key === '$queryRaw' && holdAction === 'device_access:revoke') return (...args: any[]) => {
        if (String(args[0]).includes('device_grants')) attempted()
        return (t.$queryRaw as any)(...args)
      }
      return Reflect.get(t, key)
    } })), { timeout: 15000 })
    const value = Reflect.get(target, property); return typeof value === 'function' ? value.bind(target) : value
  } })
  const app = buildServer({ prisma: db, logger: false }); await app.ready()
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'initial@example.invalid' } })
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: admin.email, password: 'temporary-test-password-for-db' } })
    expect(login.statusCode).toBe(200)
    const headers = { authorization: 'Bearer ' + login.json().accessToken }
    for (const order of ['revoke-first', 'pair-first']) {
      holdAction = ''
      const id = randomUUID()
      const user = await prisma.user.create({ data: { email: id + '@example.invalid', name: 'test', passwordHash: 'unusable-test-only', role: 'OPERATOR' } })
      const company = await prisma.clientCompany.create({ data: { cnpj: id, corporateName: 'test', tradeName: 'test' } })
      const device = await prisma.device.create({ data: { id, clientCompanyId: company.id, hostname: 'test', osName: 'test', osVersion: 'test', publicKeyEd25519: id } })
      const grant = { deviceId: id, userId: user.id, scope: 'VIEW' }
      expect((await app.inject({ method: 'POST', url: '/api/v1/device-access/grant', headers, payload: grant })).statusCode).toBe(200)
      const invitation = await app.inject({ method: 'POST', url: '/api/v1/agent-pairing/invitations', headers, payload: { deviceId: id, operatorId: user.id } })
      expect(invitation.statusCode).toBe(201)
      const { invitationId, token } = invitation.json(); const keys = generateKeyPairSync('ed25519')
      const publicKey = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
      const signature = sign(null, Buffer.from(`remotedesk-pair:v1:${invitationId}:${token}:${publicKey}`), keys.privateKey).toString('base64url')
      const accept = () => app.inject({ method: 'POST', url: '/api/v1/agent-pairing/accept', payload: { invitationId, token, publicKey, signature } })
      const revoke = () => app.inject({ method: 'POST', url: '/api/v1/device-access/revoke', headers, payload: grant })
      arm(order === 'revoke-first' ? 'device_access:revoke' : 'agent_pairing:accept')
      const first = order === 'revoke-first' ? revoke() : accept()
      await locked
      const second = order === 'revoke-first' ? accept() : revoke()
      try { await competing } finally { unlock() }
      const [firstResponse, secondResponse] = await Promise.all([first, second])
      expect([firstResponse.statusCode, secondResponse.statusCode]).toEqual(order === 'revoke-first' ? [200,400] : [200,200])
      expect((await prisma.deviceGrant.findUniqueOrThrow({ where: { deviceId_userId_scope: grant } })).revokedAt).not.toBeNull()
      expect(await prisma.agentIdentity.count({ where: { deviceId: id } })).toBe(order === 'revoke-first' ? 0 : 1)
      expect(Boolean((await prisma.agentPairing.findUniqueOrThrow({ where: { id: invitationId } })).consumedAt)).toBe(order === 'pair-first')
    }
  } finally { unlock(); await app.close(); await prisma.$disconnect() }
}, 30000)
