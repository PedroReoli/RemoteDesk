import { useCallback, useRef } from 'react'
import { createCorrelationId, UiEventLog } from '../services/uiEventLog'
import type { UiEventInput } from '../types/uiEvents'

export function useOperationLog(version?: string) {
  const log = useRef(new UiEventLog(version))
  const correlationId = useRef(createCorrelationId())

  const record = useCallback((input: Omit<UiEventInput, 'correlationId'> & { correlationId?: string }) => {
    return log.current.append({ ...input, correlationId: input.correlationId || correlationId.current })
  }, [])

  const startOperation = useCallback(() => {
    correlationId.current = createCorrelationId()
    return correlationId.current
  }, [])

  return { record, startOperation, correlationId, events: log.current.list() }
}
