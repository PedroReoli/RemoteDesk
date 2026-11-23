import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const stylesPath = resolve(process.cwd(), 'src/styles/globals.css')

describe('globals.css: movimento reduzido', () => {
  it('mantém o bloco @media Balanceado', () => {
    const css = readFileSync(stylesPath, 'utf8')
    const openingBraces = (css.match(/\{/g) ?? []).length
    const closingBraces = (css.match(/\}/g) ?? []).length

    expect(openingBraces).toBe(closingBraces)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\}/)
  })
})
