import { expect, it, vi } from 'vitest'
import { createGracefulShutdown } from '../services/graceful-shutdown.js'

const log = () => ({ info: vi.fn(), error: vi.fn() })

it('closes once when termination signals race', async () => {
  const close = vi.fn().mockResolvedValue(undefined)
  const forceExit = vi.fn()
  const logger = log()
  const shutdown = createGracefulShutdown({ close, log: logger, forceExit })
  await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')])
  expect(close).toHaveBeenCalledTimes(1)
  expect(logger.info).toHaveBeenCalledWith({ signal: 'SIGTERM' }, 'Graceful shutdown started')
  expect(forceExit).not.toHaveBeenCalled()
})

it('forces a nonzero exit when close fails or exceeds its deadline', async () => {
  for (const close of [
    vi.fn().mockRejectedValue(new Error('private failure')),
    vi.fn(() => new Promise<void>(() => {})),
  ]) {
    const forceExit = vi.fn()
    const logger = log()
    await createGracefulShutdown({ close, log: logger, timeoutMs: 5, forceExit })('SIGTERM')
    expect(forceExit).toHaveBeenCalledWith(1)
    expect(logger.error).toHaveBeenCalledWith({ signal: 'SIGTERM' }, 'Graceful shutdown failed')
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('private failure')
  }
})
