import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@remotedesk/database'
import { expect, it } from 'vitest'
import { consumeTransportNonce, issueTransportNonce } from '../services/transport-nonce.js'

const url = process.env.REMOTEDESK_TEST_DATABASE_URL
const safe = url && new URL(url).hostname === '127.0.0.1' && new URL(url).pathname === '/remotedesk_validation'
it.skipIf(!safe)('atomically consumes a request-bound nonce, including rollback and concurrent attempts', async () => {
  const db = new PrismaClient({ datasources: { db: { url } } }); const requestId = randomUUID()
  try {
    const nonce = await db.$transaction(tx => issueTransportNonce(tx, requestId, new Date(Date.now() + 60_000)))
    expect(await db.$transaction(tx => consumeTransportNonce(tx, 'wrong-request', nonce))).toBe(false)
    await expect(db.$transaction(async tx => { expect(await consumeTransportNonce(tx, requestId, nonce)).toBe(true); throw new Error('rollback') })).rejects.toThrow('rollback')
    const outcomes = await Promise.all([db.$transaction(tx => consumeTransportNonce(tx, requestId, nonce)), db.$transaction(tx => consumeTransportNonce(tx, requestId, nonce))])
    expect(outcomes.sort()).toEqual([false, true])
    expect(await db.$transaction(tx => consumeTransportNonce(tx, requestId, nonce))).toBe(false)
    await expect(db.$transaction(tx => consumeTransportNonce(tx, requestId, 'bad'))).rejects.toThrow()
  } finally { await db.$disconnect() }
}, 30000)
