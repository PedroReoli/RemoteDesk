import { createPublicKey, verify } from 'node:crypto'
import type { E2eContext } from './experimental-e2e.js'

/** Experimental only: the caller must obtain the trusted key independently and recheck revocation. */
export function agentProofTranscript(context: E2eContext, nonce: string): Buffer {
  const values = [context.requestId, context.operatorId, context.deviceId, context.operatorPublicKey, context.agentPublicKey, nonce]
  if (values.some(value => typeof value !== 'string' || !value || value.length > 256)) throw new Error('Invalid proof context')
  const bytes = Buffer.from(nonce, 'base64url')
  if (bytes.length !== 32 || bytes.toString('base64url') !== nonce) throw new Error('Invalid proof nonce')
  return Buffer.from(JSON.stringify(['remotedesk-agent-e2e-proof:v1', ...values]), 'utf8')
}

/** Verify a proof against the already trusted paired key, never a key supplied by the peer. */
export function verifyExperimentalAgentProof(context: E2eContext, nonce: string, signature: string, trustedPublicKey: string): boolean {
  try {
    const keyBytes = Buffer.from(trustedPublicKey, 'base64url')
    const sig = Buffer.from(signature, 'base64url')
    if (keyBytes.toString('base64url') !== trustedPublicKey || sig.length !== 64 || sig.toString('base64url') !== signature) return false
    const key = createPublicKey({ key: keyBytes, format: 'der', type: 'spki' })
    return key.asymmetricKeyType === 'ed25519' && verify(null, agentProofTranscript(context, nonce), key, sig)
  } catch { return false }
}
