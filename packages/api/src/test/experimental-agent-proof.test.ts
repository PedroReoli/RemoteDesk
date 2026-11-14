import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { expect, it } from 'vitest'
import { agentProofTranscript, verifyExperimentalAgentProof } from '../services/experimental-agent-proof.js'

it('binds the paired agent signature to the request, peers and fresh nonce', () => {
  const identity = generateKeyPairSync('ed25519'); const attacker = generateKeyPairSync('ed25519')
  const key = (publicKey: typeof identity.publicKey) => publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
  const context = { requestId: 'request', operatorId: 'operator', deviceId: 'device', operatorPublicKey: 'operator-ephemeral', agentPublicKey: 'agent-ephemeral' }
  const nonce = randomBytes(32).toString('base64url')
  const signature = sign(null, agentProofTranscript(context, nonce), identity.privateKey).toString('base64url')
  expect(verifyExperimentalAgentProof(context, nonce, signature, key(identity.publicKey))).toBe(true)
  expect(verifyExperimentalAgentProof({ ...context, requestId: 'other' }, nonce, signature, key(identity.publicKey))).toBe(false)
  expect(verifyExperimentalAgentProof({ ...context, operatorPublicKey: 'substituted' }, nonce, signature, key(identity.publicKey))).toBe(false)
  expect(verifyExperimentalAgentProof(context, randomBytes(32).toString('base64url'), signature, key(identity.publicKey))).toBe(false)
  expect(verifyExperimentalAgentProof(context, nonce, signature, key(attacker.publicKey))).toBe(false)
  expect(verifyExperimentalAgentProof(context, nonce, signature.slice(1), key(identity.publicKey))).toBe(false)
})
