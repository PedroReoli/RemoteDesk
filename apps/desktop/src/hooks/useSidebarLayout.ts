import { useCallback, useEffect, useState } from 'react'
import { DESKTOP_BREAKPOINT, resolveSidebarLayout, type SidebarLayout } from '../types/layout'

export function useSidebarLayout(): {
  layout: SidebarLayout
  toggleContext: () => void
} {
  const [width, setWidth] = useState(() => typeof window === 'undefined' ? DESKTOP_BREAKPOINT : window.innerWidth)
  const [contextRequested, setContextRequested] = useState(true)

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const toggleContext = useCallback(() => setContextRequested(open => !open), [])
  return { layout: resolveSidebarLayout(width, contextRequested), toggleContext }
}
