import { useLayoutEffect, useState } from 'react'

export const COLOR_THEMES = [
  ['system', 'Seguir o Windows'],
  ['dark', 'Azul escuro (Domus)'],
  ['slate', 'Grafite Pro'],
  ['midnight', 'Meia-noite OLED'],
  ['emerald', 'Esmeralda'],
  ['clean-light', 'Branco limpo'],
  ['light', 'Areia claro'],
  ['contrast', 'Alto contraste'],
] as const

export type ColorTheme = typeof COLOR_THEMES[number][0]

export function useColorTheme() {
  const [theme, setSelection] = useState<ColorTheme>(() => {
    try {
      const saved = localStorage.getItem('remotedesk.theme')
      return COLOR_THEMES.find(([value]) => value === saved)?.[0] ?? 'system'
    } catch {
      return 'system'
    }
  })

  useLayoutEffect(() => {
    const light = window.matchMedia('(prefers-color-scheme: light)')
    const apply = () => { document.documentElement.dataset.theme = theme === 'system' ? (light.matches ? 'light' : 'dark') : theme }
    apply()
    if (theme === 'system') light.addEventListener('change', apply)
    return () => {
      light.removeEventListener('change', apply)
      delete document.documentElement.dataset.theme
    }
  }, [theme])

  function setTheme(value: ColorTheme) {
    setSelection(value)
    try { localStorage.setItem('remotedesk.theme', value) } catch { /* Selection still works for this session. */ }
  }

  return { theme, setTheme }
}
