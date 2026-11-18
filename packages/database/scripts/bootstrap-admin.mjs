import { PrismaClient } from '../generated/client/index.js'
import { randomBytes, scrypt as scryptCallback } from 'node:crypto'
import { promisify } from 'node:util'

const email = (process.env.BOOTSTRAP_EMAIL || '').trim().toLowerCase()
const name = (process.env.BOOTSTRAP_NAME || '').trim()
if (!email || email.length > 254 || !email.includes('@') || !name || name.length > 200 || process.stdin.isTTY) {
  console.error('Set BOOTSTRAP_EMAIL and BOOTSTRAP_NAME; provide password via private stdin (not command arguments).')
  process.exit(1)
}
let password = ''
for await (const chunk of process.stdin) {
  password += chunk.toString('utf8')
  if (Buffer.byteLength(password) > 1024) throw new Error('Password input too large')
}
password = password.replace(/\r?\n$/, '')
if (password.length < 15 || password.length > 256) throw new Error('Password must contain 15 to 256 characters')
const salt = randomBytes(16).toString('hex')
const key = await promisify(scryptCallback)(password, salt, 64)
password = ''
const passwordHash = `scrypt-v1$${salt}$${key.toString('hex')}`
const prisma = new PrismaClient()
try {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(19780619)`
    if (await tx.user.count() !== 0) throw new Error('Bootstrap refused: users already exist')
    await tx.user.create({ data: { email, name, passwordHash, role: 'ADMIN' } })
  })
  console.log('Initial administrator created.')
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Bootstrap failed')
  process.exitCode = 1
} finally { await prisma.$disconnect() }
