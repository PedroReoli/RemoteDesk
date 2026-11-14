type ShutdownSignal = 'SIGINT' | 'SIGTERM'

type ShutdownLog = {
  info: (data: Record<string, unknown>, message: string) => void
  error: (data: Record<string, unknown>, message: string) => void
}

export function createGracefulShutdown(options: {
  close: () => Promise<void>
  log: ShutdownLog
  timeoutMs?: number
  forceExit?: (code: number) => void
}): (signal: ShutdownSignal) => Promise<void> {
  let task: Promise<void> | undefined
  return (signal) => {
    if (task) return task
    task = (async () => {
      options.log.info({ signal }, 'Graceful shutdown started')
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          options.close(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('shutdown timeout')), options.timeoutMs ?? 10_000)
            timer.unref()
          }),
        ])
      } catch {
        options.log.error({ signal }, 'Graceful shutdown failed')
        const forceExit = options.forceExit ?? ((code: number) => process.exit(code))
        forceExit(1)
      } finally {
        if (timer) clearTimeout(timer)
      }
    })()
    return task
  }
}
