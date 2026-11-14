import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex')
  const key = await scrypt(password, salt, 64) as Buffer
  return `scrypt-v1$${salt}$${key.toString('hex')}`
}
export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [version, salt, hash, extra] = encoded.split('$')
  if (version !== 'scrypt-v1' || !/^[0-9a-f]{32}$/.test(salt ?? '') || !/^[0-9a-f]{128}$/.test(hash ?? '') || extra !== undefined) return false
  const expected = Buffer.from(hash, 'hex')
  const actual = await scrypt(password, salt, 64) as Buffer
  return timingSafeEqual(expected, actual)
}
