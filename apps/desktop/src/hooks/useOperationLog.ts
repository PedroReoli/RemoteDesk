import { useCallback, useRef } from 'react'
import { createCorrelationId, UiEventLog } from '../services/uiEventLog'
import type { UiEventInput } from '../types/uiEvents'

export function useOperationLog(version?: string) {
  const log = useRef(new UiEventLog(version))
  const correlationId = useRef(createCorrelationId())

  const record = useCallback((input: Omit<UiEventInput, 'correlationId'> & { correlationId?: string }) => {
    const event = log.current.append(input)
    correlationId.current = event.correlationId
    return event
  }, [])

  return { record, correlationId, events: log.current.list() }
}
