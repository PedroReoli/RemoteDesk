import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, type TLSSocket } from 'node:tls'
import { PrismaClient } from '@remotedesk/database'
import { expect, it } from 'vitest'
import { buildServer } from '../server.js'
import { createSignalingRelay } from '../services/signaling-relay.js'
import { mutualProofTranscript } from '../services/experimental-mutual-proof.js'

const url = process.env.REMOTEDESK_TEST_DATABASE_URL
const safe = url && new URL(url).hostname === '127.0.0.1' && new URL(url).pathname === '/remotedesk_validation'
it.skipIf(!safe)('relay handshake uses PostgreSQL transaction, rejects replay and closes on revocation and audit failure', async () => {
  const prisma = new PrismaClient({ datasources: { db: { url } } }); let failAudit = false
  const db = new Proxy(prisma, { get(target, prop) {
    if (prop === '$transaction') return (fn: any) => target.$transaction(async tx => fn(new Proxy(tx, { get(t, key) {
      if (key === 'aiAction') return new Proxy(t.aiAction, { get(delegate, op) { if (op === 'create') return (args: any) => { if (failAudit && args.data.action === 'transport:handshake') throw new Error('audit failure'); return delegate.create(args) }; return Reflect.get(delegate, op) } })
      const value = Reflect.get(t, key); return typeof value === 'function' ? value.bind(t) : value
    } })))
    const value = Reflect.get(target, prop); return typeof value === 'function' ? value.bind(target) : value
  } })
  const dir = mkdtempSync(join(tmpdir(), 'rd-pg-relay-')); const keyPath = join(dir, 'key.pem'); const certPath = join(dir, 'cert.pem')
  const sockets: TLSSocket[] = []; const app = buildServer({ prisma: db, logger: false }); let relay: ReturnType<typeof createSignalingRelay> | undefined
  try {
    const id = randomUUID(); const requestId = randomUUID(); const userId = randomUUID(); const challengeId = randomUUID()
    const agent = generateKeyPairSync('ed25519'); const operator = generateKeyPairSync('ed25519')
    const encode = (key: typeof agent.publicKey) => key.export({ type: 'spki', format: 'der' }).toString('base64url')
    const pairedAt = new Date(); const publicKey = encode(agent.publicKey); const keyHash = createHash('sha256').update(publicKey).digest('hex')
    const company = await prisma.clientCompany.create({ data: { cnpj: id, corporateName: 'test', tradeName: 'test' } })
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid`, name: 'test', passwordHash: 'unused', role: 'OPERATOR' } })
    await prisma.device.create({ data: { id, clientCompanyId: company.id, hostname: 'test', osName: 'test', osVersion: 'test', publicKeyEd25519: id } })
    await prisma.deviceGrant.create({ data: { deviceId: id, userId, scope: 'VIEW' } })
    await prisma.agentIdentity.create({ data: { deviceId: id, publicKey, pairedAt, expiresAt: new Date(Date.now() + 600000) } })
    await prisma.agentChallenge.create({ data: { id: challengeId, deviceId: id, nonceHash: randomUUID(), keyHash, pairedAt, expiresAt: new Date(Date.now() + 60000), consumedAt: new Date() } })
    await prisma.sessionRequest.create({ data: { id: requestId, deviceId: id, operatorId: userId, scope: 'VIEW', status: 'APPROVED', expiresAt: new Date(Date.now() + 120000) } })
    await prisma.$executeRaw`INSERT INTO operator_identities ("userId", "publicKey") VALUES (${userId}, ${encode(operator.publicKey)})`
    const openssl = existsSync('C:\\Program Files\\Git\\usr\\bin\\openssl.exe') ? 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe' : 'openssl'
    execFileSync(openssl, ['req','-x509','-newkey','rsa:2048','-nodes','-keyout',keyPath,'-out',certPath,'-days','1','-subj','/CN=localhost'], { stdio: 'ignore' })
    const cert = readFileSync(certPath); await app.ready()
    relay = createSignalingRelay({ db, tls: { key: readFileSync(keyPath), cert }, verifyToken: token => app.jwt.verify<Record<string, unknown>>(token), monitorIntervalMs: 30 })
    await new Promise<void>(resolve => relay!.listen(0, '127.0.0.1', resolve)); const address = relay.address(); if (!address || typeof address === 'string') throw new Error('address')
    const client = async () => {
      const socket = connect({ port: address.port, host: '127.0.0.1', servername: 'localhost', ca: cert }); sockets.push(socket); socket.on('error', () => {})
      const closed = new Promise<void>(resolve => socket.once('close', () => resolve())); const queue: any[] = []; const waiters: Array<(x: any) => void> = []; let buf = ''
      socket.on('data', chunk => { buf += chunk.toString(); let p; while ((p = buf.indexOf('\n')) >= 0) { const value = JSON.parse(buf.slice(0,p)); buf = buf.slice(p+1); const waiter = waiters.shift(); if (waiter) waiter(value); else queue.push(value) } })
      await new Promise<void>((resolve,reject) => { socket.once('secureConnect',resolve); socket.once('error',reject) })
      return { send: (value: unknown) => socket.write(JSON.stringify(value)+'\n'), closed, next: async () => queue.length ? queue.shift() : Promise.race([new Promise(resolve => waiters.push(resolve)), new Promise((_,reject) => setTimeout(() => reject(new Error('timeout')),3000))]) }
    }
    const opToken = app.jwt.sign({ sub: userId }, { expiresIn: '2m' }); const agentToken = app.jwt.sign({ kind: 'agent', sub: id, challengeId, keyHash, pairedAt: pairedAt.toISOString() }, { expiresIn: '2m' })
    const unauthOp = await client(); const unauthAgent = await client()
    unauthOp.send({type:'join',role:'operator',token:opToken,requestId,scope:'VIEW'}); unauthAgent.send({type:'join',role:'agent',token:agentToken,requestId,scope:'VIEW'})
    expect(await unauthOp.next()).toEqual({type:'ready'}); expect(await unauthAgent.next()).toEqual({type:'ready'})
    unauthOp.send({type:'signal',kind:'ice',payload:JSON.stringify({type:'remotedesk-cipher:v1',ciphertext:'example'})})
    await Promise.race([Promise.all([unauthOp.closed,unauthAgent.closed]), new Promise((_,reject) => setTimeout(() => reject(new Error('pre-handshake media timeout')),3000))])
    const begin = async () => {
      const o = await client(); const a = await client()
      o.send({ type:'join', role:'operator', token:opToken, requestId, scope:'VIEW' }); a.send({ type:'join', role:'agent', token:agentToken, requestId, scope:'VIEW' })
      expect(await o.next()).toEqual({ type:'ready' }); expect(await a.next()).toEqual({ type:'ready' })
      o.send({ type:'handshake-key', key:encode(generateKeyPairSync('x25519').publicKey) }); a.send({ type:'handshake-key', key:encode(generateKeyPairSync('x25519').publicKey) })
      const c = await o.next(); expect(await a.next()).toEqual(c)
      const context = { requestId:c.requestId, operatorId:c.operatorId, deviceId:c.deviceId, operatorPublicKey:c.operatorPublicKey, agentPublicKey:c.agentPublicKey }
      const opSignature = sign(null, mutualProofTranscript('operator', context, c.nonce), operator.privateKey).toString('base64url')
      const agentSignature = sign(null, mutualProofTranscript('agent', context, c.nonce), agent.privateKey).toString('base64url')
      return { o, a, c, opSignature, agentSignature }
    }
    const first = await begin(); first.o.send({type:'handshake-proof', signature:first.opSignature})
    const peerProof = JSON.stringify({type:'remotedesk-peer-proof:v1',role:'operator',challenge:{requestId:first.c.requestId,operatorId:first.c.operatorId,deviceId:first.c.deviceId,operatorPublicKey:first.c.operatorPublicKey,agentPublicKey:first.c.agentPublicKey,nonce:first.c.nonce},signature:first.opSignature})
    first.o.send({type:'signal',kind:'ice',payload:peerProof})
    expect(await first.a.next()).toEqual({type:'signal',kind:'ice',payload:peerProof})
    first.a.send({type:'handshake-proof', signature:first.agentSignature})
    expect(await first.o.next()).toEqual({type:'handshake-verified'}); expect(await first.a.next()).toEqual({type:'handshake-verified'})
    const ciphertext = JSON.stringify({type:'remotedesk-cipher:v1',ciphertext:'example'})
    first.o.send({type:'signal',kind:'ice',payload:ciphertext})
    expect(await first.a.next()).toEqual({type:'signal',kind:'ice',payload:ciphertext})
    expect(await prisma.$transaction(tx => import('../services/transport-nonce.js').then(m => m.consumeTransportNonce(tx, requestId, first.c.nonce)))).toBe(false)
    await prisma.deviceGrant.update({ where:{deviceId_userId_scope:{deviceId:id,userId,scope:'VIEW'}}, data:{revokedAt:new Date()} })
    await Promise.race([Promise.all([first.o.closed, first.a.closed]), new Promise((_,reject) => setTimeout(() => reject(new Error('revoke timeout')),3000))])
    await prisma.deviceGrant.update({ where:{deviceId_userId_scope:{deviceId:id,userId,scope:'VIEW'}}, data:{revokedAt:null} })
    const replay = await begin()
    replay.o.send({type:'handshake-proof', signature:first.opSignature}); replay.a.send({type:'handshake-proof', signature:first.agentSignature})
    await Promise.race([Promise.all([replay.o.closed, replay.a.closed]), new Promise((_,reject) => setTimeout(() => reject(new Error('replay timeout')),3000))])
    const second = await begin(); failAudit = true
    second.o.send({type:'handshake-proof', signature:second.opSignature}); second.a.send({type:'handshake-proof', signature:second.agentSignature})
    await Promise.race([Promise.all([second.o.closed, second.a.closed]), new Promise((_,reject) => setTimeout(() => reject(new Error('audit timeout')),3000))]); failAudit = false
    const nonceHash = createHash('sha256').update(Buffer.from(second.c.nonce,'base64url')).digest('hex')
    const rows = await prisma.$queryRaw<Array<{consumedAt: Date | null}>>`SELECT "consumedAt" FROM transport_nonces WHERE "nonceHash" = ${nonceHash}`
    expect(rows[0].consumedAt).toBeNull()
    expect(await prisma.aiAction.count({where:{actor:userId,action:'transport:handshake'}})).toBe(1)
  } finally {
    for (const socket of sockets) socket.destroy(); if (relay) await relay.closeRelay(); await app.close(); await prisma.$disconnect()
    if (existsSync(keyPath)) unlinkSync(keyPath); if (existsSync(certPath)) unlinkSync(certPath); rmdirSync(dir)
  }
}, 30000)
