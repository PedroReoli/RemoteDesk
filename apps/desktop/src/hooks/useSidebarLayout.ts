import { useCallback, useState } from 'react'
import type { SidebarLayout } from '../types/layout'

export function useSidebarLayout(): {
  layout: SidebarLayout
  toggleContext: () => void
} {
  const [contextOpen, setContextOpen] = useState(false)
  const toggleContext = useCallback(() => setContextOpen(open => !open), [])
  return { layout: { contextOpen }, toggleContext }
}
