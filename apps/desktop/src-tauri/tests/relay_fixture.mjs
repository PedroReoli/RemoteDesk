// Test-only subprocess: production relay implementation, simulated DB and identity verifier.
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { existsSync, readFileSync, writeFileSync, appendFileSync, renameSync } from 'node:fs'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { connect } from 'node:tls'
import { createInterface } from 'node:readline'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
      const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL)
      if (existsSync(candidate)) return next(candidate.href, context)
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) return { format: 'module', shortCircuit: true, source: stripTypeScriptTypes(readFileSync(new URL(url), 'utf8')) }
    return next(url, context)
  },
})
const root = process.argv[2]
const nativeRole = process.argv[3] || 'agent'
const mutualMode = process.argv[4] || ''
const mutual = Boolean(mutualMode) && mutualMode!=='quiet'
const repo = resolve(fileURLToPath(new URL('../../../..', import.meta.url)))
const { createSignalingRelay } = await import(pathToFileURL(join(repo, 'packages/api/src/services/signaling-relay.ts')).href)
const openssl = existsSync('C:/Program Files/Git/usr/bin/openssl.exe') ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl'
const key = join(root, 'key.pem'); const cert = join(root, 'cert.pem')
execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' })
const encode = key => key.export({format:'der',type:'spki'}).toString('base64url')
const nativeKey = createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),Buffer.alloc(32,21)]),format:'der',type:'pkcs8'})
const secondNativeKey = createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),Buffer.alloc(32,22)]),format:'der',type:'pkcs8'})
const remoteKey = mutualMode.startsWith('two-native') ? {privateKey:secondNativeKey,publicKey:createPublicKey(secondNativeKey)} : generateKeyPairSync('ed25519')
const operatorIdentity = nativeRole==='operator' ? createPublicKey(nativeKey) : remoteKey.publicKey
const agentIdentity = nativeRole==='agent' ? createPublicKey(nativeKey) : remoteKey.publicKey
writeFileSync(join(root,'peer-public'),encode(remoteKey.publicKey))
const pairedAt = new Date('2026-01-01'); const publicKey = encode(agentIdentity); const keyHash = createHash('sha256').update(publicKey).digest('hex')
const nonces=new Map()
const grant = { revokedAt: null }
const request = { id: 'r1', deviceId: 'd1', operatorId: 'u1', scope: mutualMode.includes('control')?'CONTROL':'VIEW', status: 'APPROVED', expiresAt: new Date(Date.now() + 120000) }
const claims = { kind: 'agent', sub: 'd1', challengeId: 'c1', pairedAt: pairedAt.toISOString(), keyHash, exp: Math.floor(Date.now() / 1000) + 120 }
const db = {
  $queryRaw: async (sql) => sql.join('').includes('operator_identities') ? [{publicKey:encode(operatorIdentity),version:1,revokedAt:null}] : [],
  $executeRaw: async (sql,...values) => {
    const query=sql.join('')
    if(query.startsWith('INSERT INTO transport_nonces')) {nonces.set(values[0],false);return 1}
    if(query.startsWith('UPDATE transport_nonces')) {if(nonces.get(values[0])!==false)return 0;nonces.set(values[0],true);return 1}
    return 0
  },
  aiAction:{create:async({data})=>{if(data.action==='transport:handshake')writeFileSync(join(root,'handshake-audited'),'yes');return {}}},
  device: { findUnique: async () => ({ id: 'd1', deletedAt: null }) },
  user: { findUnique: async () => ({ id: 'u1', isActive: true, role: 'OPERATOR', deletedAt: null }) },
  deviceGrant: { findUnique: async () => grant },
  sessionRequest: { findUnique: async ({ where }) => where.id === 'r1' ? request : null },
  agentIdentity: { findUnique: async () => ({ publicKey, pairedAt, expiresAt: request.expiresAt, revokedAt: null }) },
  agentChallenge: { findUnique: async () => ({ deviceId: 'd1', keyHash, pairedAt, consumedAt: new Date() }) },
}
db.$transaction = async (callback) => callback(db)
const relay = createSignalingRelay({ db, verifyToken: (token) => {
  if (token === 'example-agent-test-only') return claims
  if (token === 'example-operator-test-only') return { sub: 'u1', exp: claims.exp }
  throw new Error('Invalid test identity')
}, tls: { key: readFileSync(key), cert: readFileSync(cert) }, monitorIntervalMs: 30 })
await new Promise((done) => relay.listen(0, '127.0.0.1', done))
const port = relay.address().port
writeFileSync(join(root, 'port.tmp'), String(port))
renameSync(join(root, 'port.tmp'), join(root, 'port'))
const peerRole = nativeRole === 'agent' ? 'operator' : 'agent'
// Test-only malicious relay injection: bypass forwarding to exercise the native
// receiver independently of the production relay's rejection of plaintext data.
let nativeSocket
let observedCipher
relay.on('secureConnection', socket => {
  let observation=''
  socket.on('data',chunk=>{
    observation+=chunk.toString('utf8')
    while(observation.includes('\n')){
      const end=observation.indexOf('\n');const line=observation.slice(0,end);observation=observation.slice(end+1)
      try{const signal=JSON.parse(line);if(signal.type==='signal'&&signal.kind==='ice'){const wrapped=JSON.parse(signal.payload);if(wrapped.type==='remotedesk-cipher:v1'){observedCipher=signal;appendFileSync(join(root,'cipher-observed'),line+'\n')}}}catch{ /* observation is best-effort */ }
    }
  })
  let joinBuffer = ''
  const identify = chunk => {
    joinBuffer += chunk.toString('utf8')
    if (joinBuffer.length > 16384) { socket.off('data', identify); return }
    if (!joinBuffer.includes('\n')) return
    socket.off('data', identify)
    try { if (JSON.parse(joinBuffer.split('\n')[0]).role === nativeRole) nativeSocket = socket } catch { /* relay handles invalid join */ }
  }
  socket.on('data', identify)
})
const peer = mutualMode.startsWith('two-native') ? null : connect({ host: '127.0.0.1', servername: 'localhost', port, ca: readFileSync(cert), rejectUnauthorized: true }, () => {
  peer.write(JSON.stringify({ type: 'join', role: peerRole, token: `example-${peerRole}-test-only`, requestId: 'r1', scope: request.scope }) + '\n')
})
peer?.on('error', () => {})
peer?.on('close', () => writeFileSync(join(root, 'peer-closed'), 'closed'))
let buffer = ''
const ephemeral = generateKeyPairSync('x25519')
let lastProofSignal
const transcript=(role,c)=>Buffer.from(JSON.stringify(['remotedesk-mutual-proof:v1',role,c.requestId,c.operatorId,c.deviceId,c.operatorPublicKey,c.agentPublicKey,c.nonce]))
peer?.on('data', (chunk) => {
  buffer += chunk.toString('utf8')
  while (buffer.includes('\n')) {
    const end = buffer.indexOf('\n'); const line = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1)
    if(line.type==='ready' && mutual) peer.write(JSON.stringify({type:'handshake-key',key:encode(ephemeral.publicKey)})+'\n')
    if(line.type==='handshake-challenge' && mutual) {
      const {type,...challenge}=line; void type
      const signature=sign(null,transcript(peerRole,challenge),remoteKey.privateKey).toString('base64url')
      peer.write(JSON.stringify({type:'handshake-proof',signature})+'\n')
      const payload={type:'remotedesk-peer-proof:v1',role:peerRole,challenge,signature}
      if(mutualMode==='bad-proof') payload.signature=Buffer.alloc(64,1).toString('base64url')
      if(mutualMode==='substitution') payload.challenge={...challenge,nonce:Buffer.alloc(32,2).toString('base64url')}
      lastProofSignal=JSON.stringify({type:'signal',kind:'ice',payload:JSON.stringify(payload)})+'\n'
      peer.write(lastProofSignal)
    }
    if (line.type === 'ready' && peerRole === 'operator' && !mutual && mutualMode!=='quiet') peer.write(JSON.stringify({ type: 'signal', kind: 'offer', payload: 'actual-node-offer-test-only' }) + '\n')
    if (line.type === 'signal') {
      if(mutual) {
        try {
          const proof=JSON.parse(line.payload)
          if(proof.type==='remotedesk-peer-proof:v1' && verify(null,transcript(nativeRole,proof.challenge),createPublicKey(nativeKey),Buffer.from(proof.signature,'base64url'))) writeFileSync(join(root,'peer-proof-verified'),'yes')
        }catch{ /* invalid peer proof is handled by the native client */ }
        continue
      }
      writeFileSync(join(root, 'received'), JSON.stringify(line))
      if (line.kind === 'offer' && peerRole === 'agent') peer.write(JSON.stringify({ type: 'signal', kind: 'answer', payload: 'actual-node-answer-test-only' }) + '\n')
    }
  }
})
createInterface({ input: process.stdin }).on('line', async (line) => {
  if (line === 'revoke') grant.revokedAt = new Date()
  if(line==='silence-native'&&nativeSocket){
    nativeSocket.pause()
    const timer=setInterval(()=>{if(nativeSocket.destroyed){clearInterval(timer);return}nativeSocket.write(JSON.stringify({type:'signal',kind:'ice',payload:'synthetic-plain-keepalive-only'})+'\n')},150)
    timer.unref()
  }
  if (line === 'replay-proof' && lastProofSignal) peer.write(lastProofSignal)
  if ((line === 'replay-cipher'||line==='tamper-cipher')&&observedCipher){
    const signal=structuredClone(observedCipher)
    if(line==='tamper-cipher'){const wrapped=JSON.parse(signal.payload);wrapped.packet.seq=1;wrapped.packet.tag=Buffer.alloc(16,1).toString('base64url');signal.payload=JSON.stringify(wrapped)}
    nativeSocket?.write(JSON.stringify(signal)+'\n')
  }
  if (line === 'inject-native-frame') nativeSocket?.write(JSON.stringify({ type: 'frame', seq: 0, frameId: 'synthetic', part: 0, parts: 1, displayId: 0, width: 1, height: 1, format: 'jpeg', timestamp: 123, data: '/9j/2Q==' }) + '\n')
  if (line === 'stop') { peer?.destroy(); await relay.closeRelay(); process.exit(0) }
})
