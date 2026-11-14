import { expect, it, vi } from 'vitest'
import { prisma } from '@remotedesk/database'
import { buildServer } from '../server.js'

it('checks the default database for readiness while keeping liveness independent', async () => {
  const query = vi.spyOn(prisma, '$queryRaw')
    .mockResolvedValueOnce([{ '?column?': 1 }])
    .mockRejectedValueOnce(new Error('Database unavailable'))
  const app = buildServer({ logger: false })

  try {
    const ready = await app.inject('/readyz')
    expect(ready.statusCode).toBe(200)
    expect(ready.json()).toEqual({ status: 'ready' })

    const unavailable = await app.inject('/readyz')
    expect(unavailable.statusCode).toBe(503)
    expect(unavailable.json()).toEqual({ status: 'not-ready' })
    expect((await app.inject('/healthz')).statusCode).toBe(200)
    expect(query).toHaveBeenCalledTimes(2)
  } finally {
    query.mockRestore()
    await app.close()
  }
})
