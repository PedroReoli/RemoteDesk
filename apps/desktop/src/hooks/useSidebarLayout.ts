import { useCallback, useState } from 'react'
import { DESKTOP_BREAKPOINT, type SidebarLayout } from '../types/layout'

export function useSidebarLayout(): {
  layout: SidebarLayout
  toggleContext: () => void
} {
  const [contextOpen, setContextOpen] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth >= DESKTOP_BREAKPOINT,
  )
  const toggleContext = useCallback(() => setContextOpen(open => !open), [])
  return { layout: { contextOpen }, toggleContext }
}
