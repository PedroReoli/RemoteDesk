import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { backup } from './backup.js'

const secret = 'backup-password-test-only'
const databaseUrl = `postgresql://pilot:${secret}@db.example.invalid:5433/remotedesk?schema=public&sslmode=require`

function fixture(t) {
  const homeDirectory = mkdtempSync(join(tmpdir(), 'remotedesk-backup-test-'))
  t.after(() => rmSync(homeDirectory, { recursive: true, force: true }))
  return homeDirectory
}

test('creates a custom-format dump without placing credentials in arguments or output', t => {
  const homeDirectory = fixture(t)
  let invocation
  const dump = backup({
    homeDirectory,
    environment: { DATABASE_URL: databaseUrl, PGSERVICE: 'must-not-survive', PGHOSTADDR: 'must-not-survive' },
    run: (command, args, options) => {
      invocation = { command, args, environment: options.env }
      writeFileSync(args.at(-1), 'test-dump')
      return { status: 0 }
    },
  })
  assert.equal(invocation.command, 'pg_dump')
  assert.deepEqual(invocation.args.slice(0, 3), ['--no-password', '--format=custom', '--file'])
  assert.equal(invocation.args.join(' ').includes(secret), false)
  assert.equal(invocation.environment.DATABASE_URL, undefined)
  assert.equal(invocation.environment.PGSERVICE, undefined)
  assert.equal(invocation.environment.PGHOST, 'db.example.invalid')
  assert.equal(invocation.environment.PGPORT, '5433')
  assert.equal(invocation.environment.PGDATABASE, 'remotedesk')
  assert.equal(invocation.environment.PGUSER, 'pilot')
  assert.equal(invocation.environment.PGPASSWORD, secret)
  assert.equal(invocation.environment.PGSSLMODE, 'require')
  assert.equal(readFileSync(dump, 'utf8'), 'test-dump')
  assert.equal(existsSync(`${dump}.partial`), false)
  assert.equal(dump.includes(secret), false)
})

test('preserves a real partial dump but never promotes it after pg_dump failure', t => {
  const homeDirectory = fixture(t)
  let partial
  assert.throws(() => backup({
    homeDirectory,
    environment: { DATABASE_URL: databaseUrl },
    run: (_command, args) => { partial = args.at(-1); writeFileSync(partial, 'incomplete'); return { status: 1 } },
  }), error => error.message === 'pg_dump falhou. Confira as permissões e a conexão. Arquivos .partial não são backups válidos.' && !error.message.includes(secret))
  assert.equal(existsSync(partial), true)
  assert.equal(existsSync(partial.replace(/\.partial$/, '')), false)
})

test('removes its empty attempt directory when pg_dump is unavailable', t => {
  const homeDirectory = fixture(t)
  let attempted
  assert.throws(() => backup({
    homeDirectory,
    environment: { DATABASE_URL: databaseUrl },
    run: (_command, args) => { attempted = args.at(-1); return { status: null, error: Object.assign(new Error('missing'), { code: 'ENOENT' }) } },
  }), /pg_dump não está no PATH/)
  assert.equal(existsSync(attempted), false)
  assert.equal(existsSync(dirname(attempted)), false)
})

test('rejects ambiguous URLs and unsupported options before invoking pg_dump', t => {
  const homeDirectory = fixture(t)
  let invoked = false
  const run = () => { invoked = true; return { status: 0 } }
  for (const DATABASE_URL of [
    'postgresql://db.example.invalid/remotedesk',
    `postgresql://pilot:${secret}@db.example.invalid/remotedesk?application_name=unsafe`,
    `https://pilot:${secret}@db.example.invalid/remotedesk`,
  ]) assert.throws(() => backup({ homeDirectory, environment: { DATABASE_URL }, run }))
  assert.equal(invoked, false)
})
