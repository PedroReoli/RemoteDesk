import { createPublicKey, verify } from 'node:crypto'
import type { E2eContext } from './experimental-e2e.js'

type Role = 'operator' | 'agent'

/** A proof primitive only. The caller must obtain both trusted keys and consume the nonce atomically. */
export function mutualProofTranscript(role: Role, context: E2eContext, nonce: string): Buffer {
  if (role !== 'operator' && role !== 'agent') throw new Error('Invalid role')
  const values = [context.requestId, context.operatorId, context.deviceId, context.operatorPublicKey, context.agentPublicKey, nonce]
  if (values.some(value => typeof value !== 'string' || !value || value.length > 256)) throw new Error('Invalid context')
  const decoded = Buffer.from(nonce, 'base64url')
  if (decoded.length !== 32 || decoded.toString('base64url') !== nonce) throw new Error('Invalid nonce')
  return Buffer.from(JSON.stringify(['remotedesk-mutual-proof:v1', role, ...values]), 'utf8')
}

function verifyProof(role: Role, context: E2eContext, nonce: string, signature: string, trustedKey: string): boolean {
  try {
    const keyBytes = Buffer.from(trustedKey, 'base64url'); const signatureBytes = Buffer.from(signature, 'base64url')
    if (keyBytes.toString('base64url') !== trustedKey || signatureBytes.length !== 64 || signatureBytes.toString('base64url') !== signature) return false
    const key = createPublicKey({ key: keyBytes, format: 'der', type: 'spki' })
    return key.asymmetricKeyType === 'ed25519' && verify(null, mutualProofTranscript(role, context, nonce), key, signatureBytes)
  } catch { return false }
}

export function verifyExperimentalMutualProof(context: E2eContext, nonce: string, signatures: Record<Role, string>, trustedKeys: Record<Role, string>): boolean {
  if (!signatures || !trustedKeys || trustedKeys.operator === trustedKeys.agent) return false
  return verifyProof('operator', context, nonce, signatures.operator, trustedKeys.operator) && verifyProof('agent', context, nonce, signatures.agent, trustedKeys.agent)
}
