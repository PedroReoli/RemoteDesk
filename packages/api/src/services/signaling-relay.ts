import { createServer, type SecureContextOptions, type TLSSocket, type Server } from 'node:tls'
import type { PrismaClient } from '@remotedesk/database'
import { isAgentValid, type AgentClaims } from '../plugins/agent-identity.js'
import { startTransportMonitor, type TransportBinding } from './transport-authorization.js'
import { validateSessionData, type DataValidationState } from './session-data.js'
import { createPublicKey } from 'node:crypto'
import { issueTransportNonce, consumeTransportNonce } from './transport-nonce.js'
import { checkTransportPrerequisitesInTransaction } from './transport-authorization.js'
import { verifyExperimentalMutualProof } from './experimental-mutual-proof.js'

type Role = 'operator' | 'agent'
type Peer = { socket: TLSSocket; role: Role; requestId: string; scope: 'VIEW' | 'CONTROL'; operator?: { sub: string; exp: number }; agent?: AgentClaims; ready: boolean; start: number; count: number; dataState: DataValidationState }
type CloseReason = 'authorization_lost' | 'idle_timeout' | 'peer_disconnected' | 'protocol_error' | 'relay_shutdown'
type AdmissionReason = 'socket_capacity' | 'unauthenticated_address_limit'
export type RelayOperationalEvent = {
  type: 'connection_accepted' | 'connection_rejected' | 'connection_closed' | 'room_ready' | 'handshake_verified' | 'room_closed'
  reason?: CloseReason | AdmissionReason
  activeSockets: number
  activeRooms: number
}
type Room = {
  operator?: Peer;
  agent?: Peer;
  binding?: TransportBinding;
  stop?: () => void;
  closing: boolean;
  openAudit?: Promise<void>;
  keys?: Partial<Record<Role, string>>;
  signatures?: Partial<Record<Role, string>>;
  nonce?: string;
  preparing?: boolean;
  verifying?: boolean;
  verifiedOperator?: { publicKey: string; version: number };
  lastCheckedAt?: number;
  lastCheckValid?: boolean;
}
type Claims = Record<string, unknown>

async function checkWithDeadline(check: () => Promise<boolean>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([check(), new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 2000); timer.unref() })])
  } finally { if (timer) clearTimeout(timer) }
}

/** TLS-only relay. The desktop bridge may carry its own encrypted envelopes after mutual proof. */
export function createSignalingRelay(options: {
  db: PrismaClient
  verifyToken: (token: string) => Claims
  tls: SecureContextOptions & { key: string | Buffer; cert: string | Buffer }
  monitorIntervalMs?: number
  maxUnauthenticatedPerAddress?: number
  onOperationalEvent?: (event: RelayOperationalEvent) => void
  /** Isolated tests only; the running application never enables media or input. */
  experimentalDataPlaneForTests?: boolean
}): Server & { closeRelay: () => Promise<void> } {
  if (!options.tls.key || !options.tls.cert) throw new Error('TLS certificate and key are required')
  const rooms = new Map<string, Room>()
  const sockets = new Set<TLSSocket>()
  const unauthenticatedByAddress = new Map<string, number>()
  const auditWrites = new Set<Promise<void>>()
  const observe = (type: RelayOperationalEvent['type'], reason?: RelayOperationalEvent['reason']) => {
    try { options.onOperationalEvent?.({ type, reason, activeSockets: sockets.size, activeRooms: rooms.size }) } catch {}
  }
  const trackAudit = (write: Promise<void>) => {
    auditWrites.add(write)
    void write.finally(() => auditWrites.delete(write)).catch(() => {})
    return write
  }
  const auditTransport = async (room: Room, action: 'transport:opened' | 'transport:closed', extra: Record<string, unknown> = {}) => {
    if (!room.binding) return
    const binding = room.binding
    await options.db.aiAction.create({ data: {
      actor: binding.operator.sub,
      action,
      target: binding.agent.sub,
      payload: { requestId: binding.requestId, scope: binding.scope, ...extra },
      correlationId: binding.requestId,
    } })
  }
  const closeRoom = (requestId: string, reason: CloseReason) => {
    const room = rooms.get(requestId)
    if (!room || room.closing) return
    room.closing = true; room.stop?.(); rooms.delete(requestId)
    if (room.openAudit) trackAudit(room.openAudit.then(() => auditTransport(room, 'transport:closed', { reason })))
    room.operator?.socket.destroy(); room.agent?.socket.destroy()
    observe('room_closed', reason)
  }
  const checkRoom = async (room: Room): Promise<boolean> => options.db.$transaction(async tx => {
    if (!room.binding || !(await checkTransportPrerequisitesInTransaction(tx, room.binding))) return false
    if (!room.verifiedOperator) return true
    const identities = await tx.$queryRaw<Array<{ publicKey: string; version: number; revokedAt: Date | null }>>`SELECT "publicKey", version, "revokedAt" FROM operator_identities WHERE "userId" = ${room.binding.operator.sub} FOR UPDATE`
    return Boolean(identities[0] && !identities[0].revokedAt && identities[0].publicKey === room.verifiedOperator.publicKey && identities[0].version === room.verifiedOperator.version)
  })
  const maxSignalPayload = 8 * 1024; const maxCipherPayload = 32 * 1024
  const maxLine = 40 * 1024; const maxSockets = 200; const maxQueue = 256 * 1024
  const maxUnauthenticatedPerAddress = Math.max(1, Math.min(options.maxUnauthenticatedPerAddress ?? 8, 32))
  const server = createServer({ ...options.tls, minVersion: 'TLSv1.2', handshakeTimeout: 5_000 }, socket => {
    if (sockets.size >= maxSockets) { observe('connection_rejected', 'socket_capacity'); socket.destroy(); return }
    const remoteAddress = socket.remoteAddress || 'unknown'
    const unauthenticated = unauthenticatedByAddress.get(remoteAddress) ?? 0
    if (unauthenticated >= maxUnauthenticatedPerAddress) { observe('connection_rejected', 'unauthenticated_address_limit'); socket.destroy(); return }
    unauthenticatedByAddress.set(remoteAddress, unauthenticated + 1)
    let admissionReleased = false
    const releaseAdmission = () => {
      if (admissionReleased) return
      admissionReleased = true
      const remaining = (unauthenticatedByAddress.get(remoteAddress) ?? 1) - 1
      if (remaining > 0) unauthenticatedByAddress.set(remoteAddress, remaining)
      else unauthenticatedByAddress.delete(remoteAddress)
    }
    sockets.add(socket); observe('connection_accepted'); socket.setTimeout(30_000, () => socket.destroy())
    const joinDeadline = setTimeout(() => { if (!peer) socket.destroy() }, 5_000)
    let peer: Peer | undefined; let closed = false; let rawBuffer = Buffer.alloc(0); let handling = false
    const send = (target: TLSSocket, data: unknown) => {
      if (target.destroyed || target.writableLength > maxQueue) { target.destroy(); return }
      target.write(JSON.stringify(data) + '\n')
    }
    const fail = () => { if (peer) closeRoom(peer.requestId, 'protocol_error'); socket.destroy() }
    socket.on('error', () => fail())
    socket.on('close', () => { closed = true; clearTimeout(joinDeadline); releaseAdmission(); sockets.delete(socket); observe('connection_closed'); if (peer) closeRoom(peer.requestId, 'peer_disconnected') })

    const handle = async (line: Buffer) => {
      let parsed: unknown
      try { parsed = JSON.parse(line.toString('utf8')) } catch { fail(); return }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { fail(); return }
      const message = parsed as Record<string, unknown>
      if (!peer) {
        if (!message || message.type !== 'join' || (message.role !== 'operator' && message.role !== 'agent') || typeof message.token !== 'string' || message.token.length > 8192 || typeof message.requestId !== 'string' || message.requestId.length > 128 || !message.requestId || (message.scope !== 'VIEW' && message.scope !== 'CONTROL')) { fail(); return }
        let claims: Claims
        try { claims = options.verifyToken(message.token) } catch { fail(); return }
        if (typeof claims.sub !== 'string' || !claims.sub || typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now()) { fail(); return }
        const request = await options.db.sessionRequest.findUnique({ where: { id: message.requestId } })
        if (!request || request.status !== 'APPROVED' || request.expiresAt <= new Date() || request.scope !== message.scope) { fail(); return }
        let op: Peer['operator']; let agent: AgentClaims | undefined
        if (message.role === 'operator') {
          if (claims.kind === 'agent' || claims.sub !== request.operatorId) { fail(); return }
          const user = await options.db.user.findUnique({ where: { id: claims.sub } })
          if (!user?.isActive || user.deletedAt || (user.role !== 'ADMIN' && user.role !== 'OPERATOR')) { fail(); return }
          op = { sub: claims.sub, exp: claims.exp }
        } else {
          if (claims.kind !== 'agent' || claims.sub !== request.deviceId || typeof claims.challengeId !== 'string' || typeof claims.keyHash !== 'string' || typeof claims.pairedAt !== 'string') { fail(); return }
          agent = claims as AgentClaims
          if (!(await isAgentValid(options.db, agent))) { fail(); return }
        }
        if (closed) return
        const room = rooms.get(message.requestId) ?? { closing: false }
        if (room.closing || room[message.role as Role]) { socket.destroy(); return }
        peer = { socket, role: message.role, requestId: message.requestId, scope: message.scope, operator: op, agent, ready: false, start: Date.now(), count: 0, dataState: {} }
        room[peer.role] = peer; rooms.set(peer.requestId, room); clearTimeout(joinDeadline); releaseAdmission()
        socket.setTimeout(15_000, () => fail())
        if (room.operator && room.agent) {
          if (room.operator.scope !== room.agent.scope || !room.operator.operator || !room.agent.agent) { fail(); return }
          room.binding = { requestId: peer.requestId, scope: peer.scope, operator: room.operator.operator, agent: room.agent.agent }
          const monitor = await startTransportMonitor(() => checkRoom(room), () => closeRoom(peer!.requestId, 'authorization_lost'), { intervalMs: options.monitorIntervalMs })
          if (!monitor.ready || room.closing || closed) { monitor.stop(); closeRoom(peer.requestId, 'authorization_lost'); return }
          room.openAudit = trackAudit(auditTransport(room, 'transport:opened'))
          try { await room.openAudit } catch { monitor.stop(); closeRoom(peer.requestId, 'authorization_lost'); return }
          if (room.closing || closed) { monitor.stop(); closeRoom(peer.requestId, 'peer_disconnected'); return }
          room.stop = monitor.stop; room.operator.ready = true; room.agent.ready = true
          room.operator.socket.setTimeout(30_000, () => closeRoom(peer!.requestId, 'idle_timeout')); room.agent.socket.setTimeout(30_000, () => closeRoom(peer!.requestId, 'idle_timeout'))
          send(room.operator.socket, { type: 'ready' }); send(room.agent.socket, { type: 'ready' })
          observe('room_ready')
        }
        return
      }
      const room = rooms.get(peer.requestId)
      if (!peer.ready || !room?.binding || room.closing || !message) { fail(); return }
      // Experimental handshake metadata only. It does not enable the data plane.
      if (message.type === 'handshake-key') {
        try {
          if (Object.keys(message).sort().join(',') !== 'key,type' || typeof message.key !== 'string' || message.key.length !== 59 || room.preparing || room.nonce || room.keys?.[peer.role]) throw new Error('invalid handshake key')
          const raw = Buffer.from(message.key, 'base64url'); const key = createPublicKey({ key: raw, type: 'spki', format: 'der' })
          if (raw.toString('base64url') !== message.key || key.asymmetricKeyType !== 'x25519') throw new Error('invalid handshake key')
          room.keys ??= {}; room.keys[peer.role] = message.key
          if (room.keys.operator && room.keys.agent) {
            if (room.keys.operator === room.keys.agent) throw new Error('duplicate key')
            room.preparing = true
            const nonce = await options.db.$transaction(async tx => {
              if (!(await checkTransportPrerequisitesInTransaction(tx, room.binding!))) throw new Error('unauthorized')
              await tx.$executeRaw`DELETE FROM transport_nonces WHERE "nonceHash" IN (SELECT "nonceHash" FROM transport_nonces WHERE "expiresAt" < CURRENT_TIMESTAMP ORDER BY "expiresAt" LIMIT 100)`
              return issueTransportNonce(tx, peer!.requestId, new Date(Date.now() + 30_000))
            })
            if (room.closing || closed) return
            room.nonce = nonce
            const challenge = { type: 'handshake-challenge', requestId: peer.requestId, operatorId: room.binding.operator.sub, deviceId: room.binding.agent.sub, operatorPublicKey: room.keys.operator, agentPublicKey: room.keys.agent, nonce }
            send(room.operator!.socket, challenge); send(room.agent!.socket, challenge)
          }
        } catch { fail() }
        return
      }
      if (message.type === 'handshake-proof') {
        try {
          if (Object.keys(message).sort().join(',') !== 'signature,type' || typeof message.signature !== 'string' || message.signature.length !== 86 || !room.nonce || !room.keys?.operator || !room.keys.agent || room.verifying || room.signatures?.[peer.role]) throw new Error('invalid proof')
          room.signatures ??= {}; room.signatures[peer.role] = message.signature
          if (room.signatures.operator && room.signatures.agent) {
            room.verifying = true
            const binding = room.binding; const nonce = room.nonce; const keys = room.keys; const signatures = room.signatures
            const valid = await options.db.$transaction(async tx => {
              if (!(await checkTransportPrerequisitesInTransaction(tx, binding))) return false
              const operators = await tx.$queryRaw<Array<{ publicKey: string; version: number; revokedAt: Date | null }>>`SELECT "publicKey", version, "revokedAt" FROM operator_identities WHERE "userId" = ${binding.operator.sub} FOR UPDATE`
              const identity = await tx.agentIdentity.findUnique({ where: { deviceId: binding.agent.sub } })
              if (!operators[0] || operators[0].revokedAt || !identity || identity.revokedAt) return false
              const context = { requestId: binding.requestId, operatorId: binding.operator.sub, deviceId: binding.agent.sub, operatorPublicKey: keys.operator!, agentPublicKey: keys.agent! }
              if (!verifyExperimentalMutualProof(context, nonce, { operator: signatures.operator!, agent: signatures.agent! }, { operator: operators[0].publicKey, agent: identity.publicKey })) return false
              if (!(await consumeTransportNonce(tx, binding.requestId, nonce))) return false
              await tx.aiAction.create({ data: { actor: binding.operator.sub, action: 'transport:handshake', target: binding.agent.sub, payload: { requestId: binding.requestId }, correlationId: binding.requestId } })
              return { publicKey: operators[0].publicKey, version: operators[0].version }
            })
            if (!valid || room.closing || closed) { fail(); return }
            room.verifiedOperator = valid
            send(room.operator!.socket, { type: 'handshake-verified' }); send(room.agent!.socket, { type: 'handshake-verified' })
            observe('handshake_verified')
          }
        } catch { fail() }
        return
      }
      let forwarded: Record<string, unknown> | null = null
      if (message.type === 'signal') {
        if (typeof message.kind !== 'string' || !['offer', 'answer', 'ice'].includes(message.kind) || typeof message.payload !== 'string' || (message.kind === 'offer' && peer.role !== 'operator') || (message.kind === 'answer' && peer.role !== 'agent')) { fail(); return }
        let reserved: unknown
        try { reserved = JSON.parse(message.payload) } catch { reserved = null }
        const cipherEnvelope = message.kind === 'ice' && reserved && typeof reserved === 'object' && (reserved as { type?: unknown }).type === 'remotedesk-cipher:v1'
        if (Buffer.byteLength(message.payload) > (cipherEnvelope ? maxCipherPayload : maxSignalPayload)) { fail(); return }
        if (!room.verifiedOperator) {
          const proof = reserved as { type?: string; role?: string; signature?: string; challenge?: Record<string, unknown> } | null
          const expected = { requestId: room.binding.requestId, operatorId: room.binding.operator.sub, deviceId: room.binding.agent.sub, operatorPublicKey: room.keys?.operator, agentPublicKey: room.keys?.agent, nonce: room.nonce }
          if (message.kind !== 'ice' || !proof || Object.keys(proof).sort().join(',') !== 'challenge,role,signature,type' || proof.type !== 'remotedesk-peer-proof:v1' || proof.role !== peer.role || !room.signatures?.[peer.role] || proof.signature !== room.signatures[peer.role] || !proof.challenge || Object.keys(proof.challenge).length !== 6 || Object.entries(expected).some(([key, value]) => !value || proof.challenge![key] !== value)) { fail(); return }
        } else if (reserved && typeof reserved === 'object' && (reserved as { type?: unknown }).type === 'remotedesk-cipher:v1' && message.kind !== 'ice') { fail(); return }
        forwarded = { type: 'signal', kind: message.kind, payload: message.payload }
      } else if (options.experimentalDataPlaneForTests === true && process.env.NODE_ENV === 'test') {
        forwarded = validateSessionData(message, peer.role, peer.scope, peer.dataState)
      }
      if (!forwarded) { fail(); return }
      const now = Date.now(); if (now - peer.start >= 1000) { peer.start = now; peer.count = 0 }
      if (++peer.count > 120) { fail(); return }
      let valid = room.lastCheckValid ?? true
      if (!room.lastCheckedAt || now - room.lastCheckedAt >= (options.monitorIntervalMs ?? 1000)) {
        valid = await checkWithDeadline(() => checkRoom(room))
        room.lastCheckedAt = now
        room.lastCheckValid = valid
      }
      if (!valid || room.closing || closed) { fail(); return }
      const target = peer.role === 'operator' ? room.agent : room.operator
      if (!target?.ready) { fail(); return }
      send(target.socket, forwarded)
    }
    const drain = async () => {
      if (handling) return
      handling = true; socket.pause()
      try {
        while (!closed) {
          const end = rawBuffer.indexOf(10)
          if (end < 0) { if (rawBuffer.length > maxLine) fail(); break }
          if (end > maxLine) { fail(); break }
          const line = rawBuffer.subarray(0, end); rawBuffer = rawBuffer.subarray(end + 1)
          await handle(line)
        }
      } catch { fail() } finally { handling = false; if (!closed && !socket.destroyed) socket.resume() }
    }
    socket.on('data', chunk => { rawBuffer = Buffer.concat([rawBuffer, chunk]); if (rawBuffer.length > maxQueue) { fail(); return }; void drain() })
  })
  server.maxConnections = maxSockets
  server.on('tlsClientError', () => {})
  server.on('close', () => { for (const requestId of [...rooms.keys()]) closeRoom(requestId, 'relay_shutdown'); for (const socket of sockets) socket.destroy() })
  let closePromise: Promise<void> | undefined
  const closeRelay = () => closePromise ??= (async () => {
    for (const requestId of [...rooms.keys()]) closeRoom(requestId, 'relay_shutdown')
    for (const socket of sockets) socket.destroy()
    if (auditWrites.size) {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        Promise.allSettled([...auditWrites]),
        new Promise<void>(resolve => { timer = setTimeout(resolve, 2000); timer.unref() }),
      ])
      if (timer) clearTimeout(timer)
    }
    if (!server.listening) return
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  })()
  return Object.assign(server, { closeRelay })
}
