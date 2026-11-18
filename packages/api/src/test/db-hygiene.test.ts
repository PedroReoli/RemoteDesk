import { expect, it, vi } from 'vitest'
import { pruneExpiredDatabaseRecords } from '../services/db-hygiene.js'
import type { PrismaClient } from '@remotedesk/database'

it('prunes expired temporary database records safely', async () => {
  const executeCalls: string[] = []
  const mockDb = {
    $executeRaw: vi.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join('')
      executeCalls.push(sql)
      if (sql.includes('idempotency_keys')) return 5
      if (sql.includes('transport_nonces')) return 12
      if (sql.includes('agent_challenges')) return 3
      return 0
    }),
  } as unknown as PrismaClient

  const result = await pruneExpiredDatabaseRecords(mockDb)

  expect(result).toEqual({
    idempotencyKeys: 5,
    transportNonces: 12,
    agentChallenges: 3,
  })
  expect(executeCalls.some(sql => sql.includes('DELETE FROM idempotency_keys'))).toBe(true)
  expect(executeCalls.some(sql => sql.includes('DELETE FROM transport_nonces'))).toBe(true)
  expect(executeCalls.some(sql => sql.includes('DELETE FROM agent_challenges'))).toBe(true)
})
