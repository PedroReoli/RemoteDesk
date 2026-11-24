export type SidebarId = 'primary' | 'context'

export interface SidebarLayout {
  contextOpen: boolean
  width: number
  breakpoint: number
}

export const DESKTOP_BREAKPOINT = 1024
export const SIDEBAR_WIDTH = 224
export const CONTEXT_SIDEBAR_WIDTH = 256

export function resolveSidebarLayout(width: number, contextOpen: boolean): SidebarLayout {
  return { contextOpen: contextOpen && width >= DESKTOP_BREAKPOINT, width, breakpoint: DESKTOP_BREAKPOINT }
}
