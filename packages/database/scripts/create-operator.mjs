import { PrismaClient } from '../generated/client/index.js'
import { randomBytes, scrypt } from 'node:crypto'
import { promisify } from 'node:util'

const email = (process.env.OPERATOR_EMAIL || '').trim().toLowerCase()
const name = (process.env.OPERATOR_NAME || '').trim()
if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 254 || !name || name.length > 200 || process.stdin.isTTY) {
  console.error('Configure OPERATOR_EMAIL e OPERATOR_NAME e envie a senha pela entrada padrão privada.')
  process.exit(1)
}

let password = ''
for await (const chunk of process.stdin.setEncoding('utf8')) {
  password += chunk
  if (Buffer.byteLength(password) > 1024) {
    console.error('A entrada da senha excede o limite.')
    process.exit(1)
  }
}
password = password.replace(/\r?\n$/, '')
if (password.length < 15 || password.length > 256) {
  console.error('A senha precisa ter de 15 a 256 caracteres.')
  process.exit(1)
}
const salt = randomBytes(16).toString('hex')
const key = await promisify(scrypt)(password, salt, 64)
password = ''
const passwordHash = `scrypt-v1$${salt}$${key.toString('hex')}`

const prisma = new PrismaClient()
try {
  const operator = await prisma.$transaction(async (tx) => {
    const admin = await tx.user.findFirst({ where: { role: 'ADMIN', isActive: true, deletedAt: null }, select: { id: true } })
    if (!admin) throw new Error('ADMIN_REQUIRED')
    return tx.user.create({
      data: { email, name, passwordHash, role: 'OPERATOR' },
      select: { id: true },
    })
  })
  console.log(`Operador criado: ${operator.id}`)
} catch (error) {
  const message = error?.code === 'P2002' ? 'Já existe uma conta com esse e-mail.'
    : error?.message === 'ADMIN_REQUIRED' ? 'Crie ou reative um administrador antes de provisionar operadores.'
      : 'Não foi possível criar o operador no banco configurado.'
  console.error(message)
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
