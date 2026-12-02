import { expect, it } from 'vitest'
import { readSupportInvite, supportInviteLink } from '../services/supportInvite'

const origin = 'https://desk.example.invalid'
const code = `RD1.${'a'.repeat(59)}.${'b'.repeat(22)}`
const link = `${origin}/convite#${code}`

it('copies the code in the fragment and accepts links from the configured server', () => {
  expect(supportInviteLink(origin, code)).toBe(link)
  expect(readSupportInvite(link, origin)).toBe(code)
  expect(readSupportInvite(` ${code}\n`, origin)).toBe(code)
})

it('rejects altered links without following them or changing the configured server', () => {
  expect(readSupportInvite(link.replace('desk.', 'other.'), origin)).toBeNull()
  expect(readSupportInvite(link.replace('/convite', '/site'), origin)).toBeNull()
  expect(readSupportInvite(link.replace('#', '?code='), origin)).toBeNull()
  expect(readSupportInvite(link.replace('/convite#', '/convite?next=1#'), origin)).toBeNull()
  expect(supportInviteLink('http://desk.example.invalid', code)).toBeNull()
  expect(supportInviteLink(origin, 'RD1.invalid')).toBeNull()
})
