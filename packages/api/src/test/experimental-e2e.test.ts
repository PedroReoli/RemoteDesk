import { generateKeyPairSync } from 'node:crypto'
import { expect, it } from 'vitest'
import { deriveExperimentalKeys, ExperimentalCipher } from '../services/experimental-e2e.js'

it('encrypts each direction and rejects modification, wrong context, reordering and replay', () => {
  const operator = generateKeyPairSync('x25519'); const agent = generateKeyPairSync('x25519')
  const encode = (key: typeof operator.publicKey) => key.export({ format: 'der', type: 'spki' }).toString('base64url')
  const context = { requestId: 'request', operatorId: 'user', deviceId: 'device', operatorPublicKey: encode(operator.publicKey), agentPublicKey: encode(agent.publicKey) }
  const operatorKeys = deriveExperimentalKeys(operator.privateKey, 'operator', context)
  const agentKeys = deriveExperimentalKeys(agent.privateKey, 'agent', context)
  expect(operatorKeys.send.equals(agentKeys.receive)).toBe(true)
  expect(operatorKeys.send.equals(operatorKeys.receive)).toBe(false)
  const op = new ExperimentalCipher(operatorKeys, 'operator'); const host = new ExperimentalCipher(agentKeys, 'agent')
  const original = Buffer.from('sample media or command'); const packet = op.encrypt(original)
  expect(packet.ciphertext).not.toContain(original.toString())
  const changed = Buffer.from(packet.ciphertext, 'base64url'); changed[0] ^= 1
  const tampered = new ExperimentalCipher(deriveExperimentalKeys(agent.privateKey, 'agent', context), 'agent')
  expect(() => tampered.decrypt({ ...packet, ciphertext: changed.toString('base64url') })).toThrow()
  expect(() => tampered.decrypt(packet)).toThrow()
  const outOfOrder = new ExperimentalCipher(deriveExperimentalKeys(agent.privateKey, 'agent', context), 'agent')
  expect(() => outOfOrder.decrypt({ ...packet, seq: 1 })).toThrow()
  expect(() => outOfOrder.decrypt(packet)).toThrow()
  expect(host.decrypt(packet)).toEqual(original)
  const reply = host.encrypt(Buffer.from('frame')); expect(op.decrypt(reply).toString()).toBe('frame')
  expect(() => host.decrypt(packet)).toThrow()
  expect(() => host.encrypt(Buffer.from('x'))).toThrow()
  const mismatched = new ExperimentalCipher(deriveExperimentalKeys(agent.privateKey, 'agent', { ...context, requestId: 'other' }), 'agent')
  expect(() => mismatched.decrypt(packet)).toThrow()
  expect(() => deriveExperimentalKeys(agent.privateKey, 'operator', context)).toThrow()
  expect(() => deriveExperimentalKeys(operator.privateKey, 'operator', { ...context, agentPublicKey: context.operatorPublicKey })).toThrow()
  const boundarySender = new ExperimentalCipher(deriveExperimentalKeys(operator.privateKey, 'operator', context), 'operator')
  const boundaryReceiver = new ExperimentalCipher(deriveExperimentalKeys(agent.privateKey, 'agent', context), 'agent')
  const boundary = Buffer.alloc(24 * 1024, 7); const boundaryPacket = boundarySender.encrypt(boundary)
  expect(boundaryReceiver.decrypt(boundaryPacket)).toEqual(boundary)
  expect(() => boundarySender.encrypt(Buffer.alloc(24 * 1024 + 1))).toThrow()
  boundarySender.destroy(); boundaryReceiver.destroy()
  op.destroy(); expect(() => op.encrypt(Buffer.from('x'))).toThrow()
  host.destroy(); mismatched.destroy()
})
