import { useLayoutEffect, useState } from 'react'

export const COLOR_THEMES = [
  ['light', 'Claro'],
  ['nexus', 'Nexus'],
  ['dark', 'Escuro'],
  ['coral', 'Coral'],
  ['carbon', 'Carbono'],
  ['steel', 'Aço'],
] as const

export type ColorTheme = typeof COLOR_THEMES[number][0]

export function useColorTheme() {
  const [theme, setSelection] = useState<ColorTheme>(() => {
    try {
      const saved = localStorage.getItem('remotedesk.theme')
      if (saved === 'light' || saved === 'clean-light') return 'light'
      if (saved === 'system') return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
      const known = COLOR_THEMES.find(([value]) => value === saved)
      return known?.[0] ?? (saved === null ? 'nexus' : 'dark')
    } catch {
      return 'nexus'
    }
  })

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('remotedesk.theme', theme) } catch { /* Theme still works for this session. */ }
    return () => {
      delete document.documentElement.dataset.theme
    }
  }, [theme])

  function setTheme(value: ColorTheme) {
    setSelection(value)
  }

  return { theme, setTheme }
}
