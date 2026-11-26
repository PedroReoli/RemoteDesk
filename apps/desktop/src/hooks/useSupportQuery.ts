import { useCallback, useEffect, useState } from 'react'
import { errorMessage } from '../services/support'

type QueryResult<T> = { status: 'success'; data: T } | { status: 'error'; message: string }
type QueryState<T> = QueryResult<T> | { status: 'idle' | 'loading' }

export function useSupportQuery<T>(load: (() => Promise<T>) | null) {
  const [revision, setRevision] = useState(0)
  const [settled, setSettled] = useState<{ load: () => Promise<T>; revision: number; result: QueryResult<T> } | null>(null)
  const reload = useCallback(() => setRevision(current => current + 1), [])

  useEffect(() => {
    if (!load) return
    let live = true
    queueMicrotask(() => {
      if (!live) return
      void load().then(
        data => { if (live) setSettled({ load, revision, result: { status: 'success', data } }) },
        error => { if (live) setSettled({ load, revision, result: { status: 'error', message: errorMessage(error) } }) },
      )
    })
    return () => { live = false }
  }, [load, revision])

  const state: QueryState<T> = !load
    ? { status: 'idle' }
    : settled?.load === load && settled.revision === revision
      ? settled.result
      : { status: 'loading' }

  return { state, reload }
}
