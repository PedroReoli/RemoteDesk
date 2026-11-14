import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, type TLSSocket } from 'node:tls'
import { expect, it } from 'vitest'
import type { PrismaClient } from '@remotedesk/database'
import { buildServer } from '../server.js'
import { createSignalingRelay } from '../services/signaling-relay.js'
import type { RelayOperationalEvent } from '../services/signaling-relay.js'
import { mutualProofTranscript } from '../services/experimental-mutual-proof.js'

it.each([false, true])('relays TLS signaling and gates experimental data (test mode: %s)', async (experimental) => {
  const dir = mkdtempSync(join(tmpdir(), 'remotedesk-tls-test-'))
  const keyPath = join(dir, 'test-key.pem'); const certPath = join(dir, 'test-cert.pem')
  const gitOpenSsl = 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe'
  const openssl = existsSync(gitOpenSsl) ? gitOpenSsl : 'openssl'
  const clients: TLSSocket[] = []
  let relay: ReturnType<typeof createSignalingRelay> | undefined
  const operatorIdentity = generateKeyPairSync('ed25519'); const agentIdentity = generateKeyPairSync('ed25519')
  let operatorRevokedAt: Date | null = null
  let auditUnavailable = false
  const encode = (key: typeof agentIdentity.publicKey) => key.export({ type: 'spki', format: 'der' }).toString('base64url')
  const pairedAt = new Date('2026-01-01'); const publicKey = encode(agentIdentity.publicKey); const keyHash = createHash('sha256').update(publicKey).digest('hex')
  const grant = { revokedAt: null as Date | null }
  const auditActions: Array<{ action: string; payload?: { requestId?: string; reason?: string } }> = []
  const operationalEvents: RelayOperationalEvent[] = []
  let databaseUnavailable = false
  const identity = { deviceId: 'd1', publicKey, pairedAt, expiresAt: new Date('2099-01-01'), revokedAt: null }
  const row = { id: 'r1', deviceId: 'd1', operatorId: 'u1', scope: 'VIEW', status: 'APPROVED', expiresAt: new Date('2099-01-01') }
  const db: any = {
    $queryRaw: async (parts: TemplateStringsArray) => parts.join('').includes('operator_identities') ? [{ publicKey: encode(operatorIdentity.publicKey), version: 1, revokedAt: operatorRevokedAt }] : [],
    $executeRaw: async () => 1,
    aiAction: { create: async ({ data }: any) => { if (auditUnavailable) throw new Error('audit unavailable'); auditActions.push(data); return data } },
    device: { findUnique: async ({ where }: any) => where.id === 'd1' ? { id: 'd1', deletedAt: null } : null },
    user: { findUnique: async ({ where }: any) => where.id === 'u1' ? { id: 'u1', isActive: true, role: 'OPERATOR', deletedAt: null } : null },
    deviceGrant: { findUnique: async ({ where }: any) => { const x = where.deviceId_userId_scope; return x.deviceId === 'd1' && x.userId === 'u1' && x.scope === row.scope ? grant : null } },
    agentIdentity: { findUnique: async ({ where }: any) => where.deviceId === 'd1' ? identity : null },
    agentChallenge: { findUnique: async ({ where }: any) => where.id === 'c1' ? { deviceId: 'd1', keyHash, pairedAt, consumedAt: new Date() } : null },
    sessionRequest: { findUnique: async ({ where }: any) => where.id === 'r1' ? row : null },
  }
  db.$transaction = async (fn: any) => { if (databaseUnavailable) throw new Error('database unavailable'); return fn(db) }
  const app = buildServer({ prisma: db as PrismaClient, logger: false })
  try {
    execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', certPath, '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' })
    const key = readFileSync(keyPath); const cert = readFileSync(certPath)
    await app.ready()
    const operatorToken = app.jwt.sign({ sub: 'u1' }, { expiresIn: '2m' })
    const agentToken = app.jwt.sign({ kind: 'agent', sub: 'd1', challengeId: 'c1', keyHash, pairedAt: pairedAt.toISOString() }, { expiresIn: '2m' })
    relay = createSignalingRelay({ db, tls: { key, cert }, verifyToken: token => app.jwt.verify<Record<string, unknown>>(token), monitorIntervalMs: 30, maxUnauthenticatedPerAddress: 2, onOperationalEvent: event => operationalEvents.push(event), experimentalDataPlaneForTests: experimental })
    await new Promise<void>(resolve => relay!.listen(0, '127.0.0.1', resolve))
    const address = relay.address(); if (!address || typeof address === 'string') throw new Error('missing address')
    const port = address.port
    const client = async () => {
      const socket = connect({ port, host: '127.0.0.1', servername: 'localhost', ca: cert, rejectUnauthorized: true })
      clients.push(socket); socket.on('error', () => {})
      const closed = new Promise<void>(resolve => socket.once('close', () => resolve()))
      const messages: any[] = []; const waiters: Array<(m: any) => void> = []; let buffer = ''
      socket.on('data', chunk => { buffer += chunk.toString('utf8'); let end: number; while ((end = buffer.indexOf('\n')) >= 0) { const m = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1); const waiter = waiters.shift(); if (waiter) waiter(m); else messages.push(m) } })
      await new Promise<void>((resolve, reject) => { socket.once('secureConnect', resolve); socket.once('error', reject) })
      const next = async () => { if (messages.length) return messages.shift(); return await Promise.race([new Promise(resolve => waiters.push(resolve)), new Promise((_, reject) => setTimeout(() => reject(new Error('message timeout')), 2000))]) }
      const send = (message: unknown) => socket.write(JSON.stringify(message) + '\n')
      return { socket, closed, next, send }
    }
    const idleOne = await client(); const idleTwo = await client(); const deniedIdle = await client()
    await Promise.race([deniedIdle.closed, new Promise((_, reject) => setTimeout(() => reject(new Error('admission limit timeout')), 2000))])
    idleOne.socket.destroy(); idleTwo.socket.destroy(); await Promise.all([idleOne.closed, idleTwo.closed])
    const badCertificate = await new Promise<boolean>(resolve => {
      const socket = connect({ port, host: '127.0.0.1', servername: 'localhost', rejectUnauthorized: true })
      socket.once('secureConnect', () => { socket.destroy(); resolve(false) })
      socket.once('error', () => { socket.destroy(); resolve(true) })
    })
    expect(badCertificate).toBe(true)
    const bad = await client()
    bad.send({ type: 'join', role: 'operator', token: agentToken, requestId: 'r1', scope: 'VIEW' })
    await bad.closed
    const op = await client(); const agent = await client()
    op.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'VIEW' })
    agent.send({ type: 'join', role: 'agent', token: agentToken, requestId: 'r1', scope: 'VIEW' })
    expect(await op.next()).toEqual({ type: 'ready' }); expect(await agent.next()).toEqual({ type: 'ready' })
    const opEphemeral = generateKeyPairSync('x25519'); const agentEphemeral = generateKeyPairSync('x25519')
    op.send({ type: 'handshake-key', key: encode(opEphemeral.publicKey) }); agent.send({ type: 'handshake-key', key: encode(agentEphemeral.publicKey) })
    const challenge = await op.next(); expect(await agent.next()).toEqual(challenge)
    const context = { requestId: challenge.requestId, operatorId: challenge.operatorId, deviceId: challenge.deviceId, operatorPublicKey: challenge.operatorPublicKey, agentPublicKey: challenge.agentPublicKey }
    op.send({ type: 'handshake-proof', signature: sign(null, mutualProofTranscript('operator', context, challenge.nonce), operatorIdentity.privateKey).toString('base64url') })
    agent.send({ type: 'handshake-proof', signature: sign(null, mutualProofTranscript('agent', context, challenge.nonce), agentIdentity.privateKey).toString('base64url') })
    expect(await op.next()).toEqual({ type: 'handshake-verified' }); expect(await agent.next()).toEqual({ type: 'handshake-verified' })
    op.send({ type: 'signal', kind: 'offer', payload: 'local-test-offer' })
    expect(await agent.next()).toEqual({ type: 'signal', kind: 'offer', payload: 'local-test-offer' })
    agent.send({ type: 'signal', kind: 'answer', payload: 'local-test-answer' })
    expect(await op.next()).toEqual({ type: 'signal', kind: 'answer', payload: 'local-test-answer' })
    const boundedCipher = JSON.stringify({ type: 'remotedesk-cipher:v1', packet: { seq: 0, ciphertext: 'x'.repeat(12 * 1024), tag: 'test' } })
    expect(Buffer.byteLength(boundedCipher)).toBeGreaterThan(8192)
    agent.send({ type: 'signal', kind: 'ice', payload: boundedCipher })
    expect(await op.next()).toEqual({ type: 'signal', kind: 'ice', payload: boundedCipher })
    operatorRevokedAt = new Date()
    await Promise.race([Promise.all([op.closed, agent.closed]), new Promise((_, reject) => setTimeout(() => reject(new Error('revocation timeout')), 3000))])
    await expect.poll(() => auditActions.some(event => event.action === 'transport:closed' && event.payload?.requestId === 'r1' && event.payload?.reason === 'authorization_lost')).toBe(true)
    expect(auditActions.some(event => event.action === 'transport:opened' && event.payload?.requestId === 'r1')).toBe(true)
    operatorRevokedAt = null
    const badOp = await client(); const badAgent = await client()
    badOp.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'VIEW' })
    badAgent.send({ type: 'join', role: 'agent', token: agentToken, requestId: 'r1', scope: 'VIEW' })
    expect(await badOp.next()).toEqual({ type: 'ready' }); expect(await badAgent.next()).toEqual({ type: 'ready' })
    badOp.send({ type: 'handshake-key', key: encode(generateKeyPairSync('x25519').publicKey) })
    badAgent.send({ type: 'handshake-key', key: encode(generateKeyPairSync('x25519').publicKey) })
    const badChallenge = await badOp.next(); await badAgent.next()
    const badContext = { requestId: badChallenge.requestId, operatorId: badChallenge.operatorId, deviceId: badChallenge.deviceId, operatorPublicKey: badChallenge.operatorPublicKey, agentPublicKey: badChallenge.agentPublicKey }
    badOp.send({ type: 'handshake-proof', signature: sign(null, mutualProofTranscript('operator', badContext, badChallenge.nonce), generateKeyPairSync('ed25519').privateKey).toString('base64url') })
    badAgent.send({ type: 'handshake-proof', signature: sign(null, mutualProofTranscript('agent', badContext, badChallenge.nonce), agentIdentity.privateKey).toString('base64url') })
    await Promise.race([Promise.all([badOp.closed, badAgent.closed]), new Promise((_, reject) => setTimeout(() => reject(new Error('invalid proof timeout')), 3000))])
    const grantOp = await client(); const grantAgent = await client()
    grantOp.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'VIEW' })
    grantAgent.send({ type: 'join', role: 'agent', token: agentToken, requestId: 'r1', scope: 'VIEW' })
    expect(await grantOp.next()).toEqual({ type: 'ready' }); expect(await grantAgent.next()).toEqual({ type: 'ready' })
    grant.revokedAt = new Date()
    await Promise.race([Promise.all([grantOp.closed, grantAgent.closed]), new Promise((_, reject) => setTimeout(() => reject(new Error('grant revocation timeout')), 3000))])
    const after = await client(); after.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'CONTROL' }); await after.closed
    grant.revokedAt = null
    row.status = 'PENDING'
    const pending = await client(); pending.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'VIEW' }); await pending.closed
    row.status = 'APPROVED'
    const expiredToken = app.jwt.sign({ sub: 'u1', exp: Math.floor(Date.now() / 1000) - 5 })
    const expired = await client(); expired.send({ type: 'join', role: 'operator', token: expiredToken, requestId: 'r1', scope: 'VIEW' }); await expired.closed
    auditUnavailable = true
    const unauditedOp = await client(); const unauditedAgent = await client()
    unauditedOp.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'VIEW' })
    unauditedAgent.send({ type: 'join', role: 'agent', token: agentToken, requestId: 'r1', scope: 'VIEW' })
    await Promise.race([Promise.all([unauditedOp.closed, unauditedAgent.closed]), new Promise((_, reject) => setTimeout(() => reject(new Error('audit failure timeout')), 3000))])
    auditUnavailable = false
    const op2 = await client(); const agent2 = await client()
    op2.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'VIEW' })
    agent2.send({ type: 'join', role: 'agent', token: agentToken, requestId: 'r1', scope: 'VIEW' })
    expect(await op2.next()).toEqual({ type: 'ready' }); expect(await agent2.next()).toEqual({ type: 'ready' })
    op2.send({ type: 'signal', kind: 'offer', payload: 'x'.repeat(8193) })
    await Promise.race([Promise.all([op2.closed, agent2.closed]), new Promise((_, reject) => setTimeout(() => reject(new Error('payload limit timeout')), 3000))])
    const op3 = await client(); const agent3 = await client()
    op3.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'VIEW' })
    agent3.send({ type: 'join', role: 'agent', token: agentToken, requestId: 'r1', scope: 'VIEW' })
    expect(await op3.next()).toEqual({ type: 'ready' }); expect(await agent3.next()).toEqual({ type: 'ready' })
    databaseUnavailable = true
    await Promise.race([Promise.all([op3.closed, agent3.closed]), new Promise((_, reject) => setTimeout(() => reject(new Error('database failure timeout')), 3000))])
    databaseUnavailable = false
    const op4 = await client(); const agent4 = await client()
    op4.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'VIEW' })
    agent4.send({ type: 'join', role: 'agent', token: agentToken, requestId: 'r1', scope: 'VIEW' })
    expect(await op4.next()).toEqual({ type: 'ready' }); expect(await agent4.next()).toEqual({ type: 'ready' })
    // One-pixel JPEG generated for this test; each part is separately base64 encoded.
    const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD896KKK/1TPhz/2Q==', 'base64')
    const middle = Math.floor(jpeg.length / 2)
    const frame = { type: 'frame', seq: 0, frameId: 'f1', part: 0, parts: 2, displayId: 0, width: 1, height: 1, format: 'jpeg', timestamp: 123, data: jpeg.subarray(0, middle).toString('base64') }
    agent4.send(frame)
    if (experimental) {
      expect(await op4.next()).toEqual(frame)
      const last = { ...frame, seq: 1, part: 1, data: jpeg.subarray(middle).toString('base64') }
      agent4.send(last); expect(await op4.next()).toEqual(last)
      expect(Buffer.concat([Buffer.from(frame.data, 'base64'), Buffer.from(last.data, 'base64')])).toEqual(jpeg)
      op4.send({ type: 'input', seq: 0, device: 'mouse', kind: 'move', x_norm: 0.5, y_norm: 0.5 })
    }
    await Promise.race([Promise.all([op4.closed, agent4.closed]), new Promise((_, reject) => setTimeout(() => reject(new Error('data gate timeout')), 3000))])
    if (experimental) {
      row.scope = 'CONTROL'
      const op5 = await client(); const agent5 = await client()
      op5.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'CONTROL' })
      agent5.send({ type: 'join', role: 'agent', token: agentToken, requestId: 'r1', scope: 'CONTROL' })
      expect(await op5.next()).toEqual({ type: 'ready' }); expect(await agent5.next()).toEqual({ type: 'ready' })
      const input = { type: 'input', seq: 0, device: 'mouse', kind: 'move', x_norm: 0.5, y_norm: 0.5 }
      op5.send(input); expect(await agent5.next()).toEqual(input)
      agent5.send(input)
      await Promise.race([Promise.all([op5.closed, agent5.closed]), new Promise((_, reject) => setTimeout(() => reject(new Error('direction gate timeout')), 3000))])
      const op6 = await client(); const agent6 = await client()
      op6.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: 'CONTROL' })
      agent6.send({ type: 'join', role: 'agent', token: agentToken, requestId: 'r1', scope: 'CONTROL' })
      expect(await op6.next()).toEqual({ type: 'ready' }); expect(await agent6.next()).toEqual({ type: 'ready' })
      let receivedAfterRevocation = false; agent6.socket.on('data', () => { receivedAfterRevocation = true })
      grant.revokedAt = new Date(); op6.send(input)
      await Promise.race([Promise.all([op6.closed, agent6.closed]), new Promise((_, reject) => setTimeout(() => reject(new Error('data revocation timeout')), 3000))])
      expect(receivedAfterRevocation).toBe(false)
      grant.revokedAt = null
    }
    const shutdownScope = row.scope
    const shutdownOp = await client(); const shutdownAgent = await client()
    shutdownOp.send({ type: 'join', role: 'operator', token: operatorToken, requestId: 'r1', scope: shutdownScope })
    shutdownAgent.send({ type: 'join', role: 'agent', token: agentToken, requestId: 'r1', scope: shutdownScope })
    expect(await shutdownOp.next()).toEqual({ type: 'ready' }); expect(await shutdownAgent.next()).toEqual({ type: 'ready' })
    await relay.closeRelay()
    await expect(relay.closeRelay()).resolves.toBeUndefined()
    await Promise.all([shutdownOp.closed, shutdownAgent.closed])
    expect(auditActions.some(event => event.action === 'transport:closed' && event.payload?.reason === 'relay_shutdown')).toBe(true)
    expect(operationalEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'connection_accepted' }),
      expect.objectContaining({ type: 'connection_rejected', reason: 'unauthenticated_address_limit' }),
      expect.objectContaining({ type: 'room_ready' }),
      expect.objectContaining({ type: 'handshake_verified' }),
      expect.objectContaining({ type: 'room_closed', reason: 'relay_shutdown' }),
    ]))
    for (const event of operationalEvents) {
      expect(Object.keys(event).every(key => ['type', 'reason', 'activeSockets', 'activeRooms'].includes(key))).toBe(true)
    }
  } finally {
    for (const c of clients) c.destroy()
    if (relay?.listening) await relay.closeRelay()
    await app.close()
    if (existsSync(keyPath)) unlinkSync(keyPath)
    if (existsSync(certPath)) unlinkSync(certPath)
    rmdirSync(dir)
  }
}, 15000)
