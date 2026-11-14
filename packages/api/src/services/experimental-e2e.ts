import { createCipheriv, createDecipheriv, createHash, createPublicKey, diffieHellman, hkdfSync, type KeyObject } from 'node:crypto'

/** Experimental cryptographic primitive only. Callers must authenticate both peer keys separately. */
export interface E2eContext { requestId: string; operatorId: string; deviceId: string; operatorPublicKey: string; agentPublicKey: string }
type Role = 'operator' | 'agent'
type Packet = { seq: number; ciphertext: string; tag: string }
const MAX_PLAINTEXT = 24 * 1024
const MAX_CIPHERTEXT_BASE64 = Math.ceil(MAX_PLAINTEXT / 3) * 4

function parsePublic(value: string): KeyObject {
  const der = Buffer.from(value, 'base64url')
  if (der.toString('base64url') !== value || der.length !== 44) throw new Error('Invalid X25519 public key')
  const key = createPublicKey({ key: der, format: 'der', type: 'spki' })
  if (key.asymmetricKeyType !== 'x25519') throw new Error('Invalid X25519 public key')
  return key
}

/** Fresh ephemeral key pair per connection is mandatory; authenticated exchange is not implemented. */
export function deriveExperimentalKeys(privateKey: KeyObject, role: Role, context: E2eContext): { send: Buffer; receive: Buffer; contextHash: Buffer } {
  if ((role !== 'operator' && role !== 'agent') || privateKey.asymmetricKeyType !== 'x25519' || !context.requestId || !context.operatorId || !context.deviceId) throw new Error('Invalid E2E context')
  const operatorKey = parsePublic(context.operatorPublicKey); const agentKey = parsePublic(context.agentPublicKey)
  if (context.operatorPublicKey === context.agentPublicKey) throw new Error('Peer keys must differ')
  const local = createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).toString('base64url')
  if (local !== (role === 'operator' ? context.operatorPublicKey : context.agentPublicKey)) throw new Error('Local key does not match context')
  const contextHash = createHash('sha256').update(JSON.stringify(['remotedesk-e2e:v1', context.requestId, context.operatorId, context.deviceId, context.operatorPublicKey, context.agentPublicKey])).digest()
  const shared = diffieHellman({ privateKey, publicKey: role === 'operator' ? agentKey : operatorKey })
  try {
    const material = Buffer.from(hkdfSync('sha256', shared, contextHash, Buffer.from('remotedesk-e2e-keys:v1'), 64))
    const opToAgent = Buffer.from(material.subarray(0, 32)); const agentToOp = Buffer.from(material.subarray(32, 64)); material.fill(0)
    return { send: role === 'operator' ? opToAgent : agentToOp, receive: role === 'operator' ? agentToOp : opToAgent, contextHash }
  } finally { shared.fill(0) }
}

/** Strict per-direction counters; on failure terminate the connection and discard keys. */
export class ExperimentalCipher {
  private sendSeq = 0
  private receiveSeq = 0
  private destroyed = false
  constructor(private readonly keys: { send: Buffer; receive: Buffer; contextHash: Buffer }, private readonly role: Role) {
    if ((role !== 'operator' && role !== 'agent') || keys.send.length !== 32 || keys.receive.length !== 32 || keys.contextHash.length !== 32) throw new Error('Invalid E2E keys')
  }
  private aad(sequence: number, direction: Role): Buffer {
    const suffix = Buffer.alloc(9); suffix[0] = direction === 'operator' ? 0 : 1; suffix.writeBigUInt64BE(BigInt(sequence), 1)
    return Buffer.concat([this.keys.contextHash, suffix])
  }
  private nonce(sequence: number): Buffer { const nonce = Buffer.alloc(12); nonce.writeBigUInt64BE(BigInt(sequence), 4); return nonce }
  encrypt(plaintext: Buffer): Packet {
    if (this.destroyed || !Buffer.isBuffer(plaintext) || !plaintext.length || plaintext.length > MAX_PLAINTEXT || this.sendSeq >= Number.MAX_SAFE_INTEGER) throw new Error('Invalid E2E payload')
    const seq = this.sendSeq; const cipher = createCipheriv('aes-256-gcm', this.keys.send, this.nonce(seq))
    cipher.setAAD(this.aad(seq, this.role))
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]).toString('base64url')
    const tag = cipher.getAuthTag().toString('base64url'); this.sendSeq++
    return { seq, ciphertext, tag }
  }
  decrypt(packet: Packet): Buffer {
    try {
      if (this.destroyed || !packet || !Number.isSafeInteger(packet.seq) || packet.seq >= Number.MAX_SAFE_INTEGER || packet.seq !== this.receiveSeq || typeof packet.ciphertext !== 'string' || packet.ciphertext.length > MAX_CIPHERTEXT_BASE64 || typeof packet.tag !== 'string') throw new Error('Invalid E2E packet')
      const ciphertext = Buffer.from(packet.ciphertext, 'base64url'); const tag = Buffer.from(packet.tag, 'base64url')
      if (!ciphertext.length || ciphertext.length > MAX_PLAINTEXT || ciphertext.toString('base64url') !== packet.ciphertext || tag.length !== 16 || tag.toString('base64url') !== packet.tag) throw new Error('Invalid E2E packet')
      const decipher = createDecipheriv('aes-256-gcm', this.keys.receive, this.nonce(packet.seq))
      decipher.setAAD(this.aad(packet.seq, this.role === 'operator' ? 'agent' : 'operator')); decipher.setAuthTag(tag)
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]); this.receiveSeq++
      return plaintext
    } catch (error) { this.destroy(); throw error }
  }
  destroy(): void { this.destroyed = true; this.keys.send.fill(0); this.keys.receive.fill(0); this.keys.contextHash.fill(0) }
}
