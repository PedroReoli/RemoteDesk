import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { expect, it } from 'vitest'
import { mutualProofTranscript, verifyExperimentalMutualProof } from '../services/experimental-mutual-proof.js'

it('requires distinct trusted identities and binds both signatures to role, session, keys and nonce', () => {
  const operator = generateKeyPairSync('ed25519'); const agent = generateKeyPairSync('ed25519'); const attacker = generateKeyPairSync('ed25519')
  const encode = (key: typeof operator.publicKey) => key.export({ type: 'spki', format: 'der' }).toString('base64url')
  const trusted = { operator: encode(operator.publicKey), agent: encode(agent.publicKey) }
  const context = { requestId: 'request', operatorId: 'operator', deviceId: 'device', operatorPublicKey: 'ephemeral-operator', agentPublicKey: 'ephemeral-agent' }
  const nonce = randomBytes(32).toString('base64url')
  const signatures = { operator: sign(null, mutualProofTranscript('operator', context, nonce), operator.privateKey).toString('base64url'), agent: sign(null, mutualProofTranscript('agent', context, nonce), agent.privateKey).toString('base64url') }
  expect(verifyExperimentalMutualProof(context, nonce, signatures, trusted)).toBe(true)
  expect(verifyExperimentalMutualProof({ ...context, agentPublicKey: 'substitute' }, nonce, signatures, trusted)).toBe(false)
  expect(verifyExperimentalMutualProof({ ...context, requestId: 'other' }, nonce, signatures, trusted)).toBe(false)
  expect(verifyExperimentalMutualProof(context, randomBytes(32).toString('base64url'), signatures, trusted)).toBe(false)
  expect(verifyExperimentalMutualProof(context, nonce, { ...signatures, operator: signatures.agent }, trusted)).toBe(false)
  expect(verifyExperimentalMutualProof(context, nonce, signatures, { ...trusted, operator: encode(attacker.publicKey) })).toBe(false)
  expect(verifyExperimentalMutualProof(context, nonce, signatures, { operator: trusted.agent, agent: trusted.agent })).toBe(false)
})
