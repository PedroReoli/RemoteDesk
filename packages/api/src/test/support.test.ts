import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { expect, it } from 'vitest'
import { digest, hostDeviceId, parseSupportCode, verifyHostProof } from '../services/support-access.js'

it('binds host enrollment to the key, timestamp, nonce and displayed hostname', () => {
  const key = generateKeyPairSync('ed25519')
  const publicKey = key.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')
  const transcript = ['remotedesk-host:v1', publicKey, 123, 'test-nonce', 'Windows test']
  const signature = sign(null, Buffer.from(JSON.stringify(transcript)), key.privateKey).toString('base64url')
  expect(verifyHostProof(publicKey, signature, transcript)).toBe(true)
  expect(verifyHostProof(publicKey, signature, [...transcript.slice(0, -1), 'Another host'])).toBe(false)
  const code = `RD1.${publicKey}.${randomBytes(16).toString('base64url')}`
  expect(code).toHaveLength(86)
  expect(parseSupportCode(code)).toEqual({ publicKey, hash: digest(code) })
  expect(hostDeviceId(publicKey)).toHaveLength(35)
  for (const invalid of ['123456', code + ' ', code.replace('RD1.', 'RD2.'), `RD1.${'a'.repeat(59)}.${'b'.repeat(22)}`]) expect(parseSupportCode(invalid)).toBeNull()
})
