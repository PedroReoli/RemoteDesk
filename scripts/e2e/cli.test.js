import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const cli = resolve(root, 'scripts/e2e/cli.js')

function run(args, environment = {}) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      REMOTEDESK_TOKEN: '',
      REMOTEDESK_API_KEY: '',
      ...environment,
    },
  })
}

test('advertises only supported read-only diagnostics', () => {
  const result = run(['help'])
  assert.equal(result.status, 0)
  assert.match(result.stdout, /Diagnóstico somente leitura/)
  assert.doesNotMatch(result.stdout, /screenshot|exec <|click <|type </)
})

test('fails closed for unknown, invalid and unauthenticated commands', () => {
  for (const args of [['obsolete'], ['perf', '0'], ['devices', '--json']]) {
    const result = run(args)
    assert.equal(result.status, 1, `${args.join(' ')} should fail`)
  }
})
