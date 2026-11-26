import { expect, it } from 'vitest'
import { postgresTestUrl } from './postgres-test-url.js'

it('skips only when the database is unconfigured and the gate is optional', () => {
  expect(postgresTestUrl(undefined)).toBeUndefined()
  expect(() => postgresTestUrl(undefined, true)).toThrow('obrigatória')
  expect(() => postgresTestUrl('')).toThrow('inválida')
})

it('accepts only the dedicated loopback database and public schema', () => {
  const local = 'postgresql://127.0.0.1:55432/remotedesk_validation'
  expect(postgresTestUrl(local, true)).toBe(local)
  expect(postgresTestUrl(local + '?schema=public')).toBe(local + '?schema=public')

  for (const url of [
    local.replace('127.0.0.1', 'database.example.invalid'),
    local.replace('postgresql', 'http'),
    local.replace('remotedesk_validation', 'postgres'),
    local + '?schema=private',
    local + '?schema=public&schema=public',
    local + '?host=database.example.invalid',
    local + '#ignored',
  ]) {
    expect(() => postgresTestUrl(url)).toThrow('banco descartável')
  }
})
