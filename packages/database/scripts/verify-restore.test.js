import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { verifyRestore } from './verify-restore.js'

const secret = 'restore-password-test-only'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'remotedesk-restore-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dump = join(root, 'trusted.dump')
  writeFileSync(dump, 'test-dump')
  return { dump, environment: {
    RESTORE_DUMP_FILE: dump,
    RESTORE_DATABASE_NAME: 'remotedesk_restore_validation',
    PGHOST: 'db.example.invalid',
    PGPORT: '5433',
    PGUSER: 'restore-role',
    PGPASSWORD: secret,
    DATABASE_URL: `postgresql://restore-role:${secret}@db.example.invalid/source`,
    PGSERVICE: 'must-not-survive',
    PGHOSTADDR: 'must-not-survive',
  } }
}

test('creates a new isolated database, restores once and verifies completed migrations', t => {
  const { dump, environment } = fixture(t)
  const calls = []
  const result = verifyRestore({ environment, run: (command, args, options) => {
    calls.push({ command, args, environment: options.env })
    return command === 'psql' ? { status: 0, stdout: '9\n' } : { status: 0 }
  } })
  assert.deepEqual(result, { database: 'remotedesk_restore_validation', migrations: 9 })
  assert.deepEqual(calls.map(({ command }) => command), ['pg_restore', 'createdb', 'pg_restore', 'psql'])
  assert.deepEqual(calls[0].args, ['--format=custom', '--list', dump])
  assert.deepEqual(calls[1].args, ['--no-password', '--template=template0', 'remotedesk_restore_validation'])
  assert.equal(calls[2].args.at(-1), dump)
  assert.equal(calls[2].args.includes('--single-transaction'), true)
  assert.equal(calls[2].args.includes('--no-acl'), true)
  assert.equal(calls[3].args.includes('--dbname=remotedesk_restore_validation'), true)
  assert.match(calls[3].args.at(-1), /rolled_back_at IS NULL/)
  for (const call of calls) {
    assert.equal(call.args.join(' ').includes(secret), false)
    assert.equal(call.environment.DATABASE_URL, undefined)
    assert.equal(call.environment.PGSERVICE, undefined)
    assert.equal(call.environment.PGHOSTADDR, undefined)
    assert.equal(call.environment.PGDATABASE, 'postgres')
    assert.equal(call.environment.PGPASSWORD, secret)
  }
})

test('rejects missing dumps, unsafe target names and invalid connection settings before running tools', t => {
  const { dump, environment } = fixture(t)
  const partial = dump + '.partial'
  const empty = join(dump, '..', 'empty.dump')
  writeFileSync(partial, 'incomplete')
  writeFileSync(empty, '')
  let invoked = false
  const run = () => { invoked = true; return { status: 0 } }
  const invalid = [
    { ...environment, RESTORE_DUMP_FILE: join(dump, 'missing') },
    { ...environment, RESTORE_DUMP_FILE: partial },
    { ...environment, RESTORE_DUMP_FILE: empty },
    { ...environment, RESTORE_DATABASE_NAME: 'remotedesk' },
    { ...environment, RESTORE_DATABASE_NAME: 'remotedesk_restore_validation;drop' },
    { ...environment, PGHOST: '' },
    { ...environment, PGPORT: '99999' },
    { ...environment, RESTORE_MAINTENANCE_DATABASE: 'remotedesk_restore_validation' },
  ]
  for (const candidate of invalid) assert.throws(() => verifyRestore({ environment: candidate, run }))
  assert.equal(invoked, false)
})

test('does not create a database for a malformed archive or a missing pg_restore', t => {
  const { environment } = fixture(t)
  for (const failure of [{ status: 1 }, { error: { code: 'ENOENT' } }]) {
    const calls = []
    assert.throws(() => verifyRestore({ environment, run: (command, args) => {
      calls.push({ command, args })
      return failure
    } }), /Nenhum banco foi criado|pg_restore não está no PATH/)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].command, 'pg_restore')
    assert.ok(calls[0].args.includes('--list'))
  }
})

test('never restores when the new database cannot be created', t => {
  const { environment } = fixture(t)
  const calls = []
  assert.throws(() => verifyRestore({ environment, run: (command) => {
    calls.push(command)
    return { status: command === 'createdb' ? 1 : 0 }
  } }), /nenhum banco existente é reutilizado ou apagado/i)
  assert.deepEqual(calls, ['pg_restore', 'createdb'])
})

test('keeps a failed isolated restore for inspection and does not claim verification', t => {
  const { environment } = fixture(t)
  const calls = []
  assert.throws(() => verifyRestore({ environment, run: (command, args) => {
    calls.push(command)
    return { status: command === 'pg_restore' && !args.includes('--list') ? 1 : 0 }
  } }), /mantido para inspeção/i)
  assert.deepEqual(calls, ['pg_restore', 'createdb', 'pg_restore'])
})

test('rejects a restored database without expected schema or completed migrations', t => {
  const { environment } = fixture(t)
  for (const stdout of ['missing\n', '0\n', '', '1unexpected\n']) {
    assert.throws(() => verifyRestore({ environment, run: command => (
      command === 'psql' ? { status: 0, stdout } : { status: 0 }
    ) }), /não contém as tabelas e migrations/i)
  }
})
