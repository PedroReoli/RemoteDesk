import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { runCommand } from './run-command.js'

const silent = { log() {} }
afterEach(() => { process.exitCode = undefined })

test('reports success without changing the process exit code', () => {
  let called = false
  const ok = runCommand('safe-command', 'Safe command', {
    execute: () => { called = true },
    logger: silent,
  })
  assert.equal(ok, true)
  assert.equal(called, true)
  assert.equal(process.exitCode, undefined)
})

test('dry-run never executes the command', () => {
  const ok = runCommand('unsafe-command', 'Dry run', {
    dryRun: true,
    execute: () => { throw new Error('must not execute') },
    logger: silent,
  })
  assert.equal(ok, true)
  assert.equal(process.exitCode, undefined)
})

test('preserves a failing command as a non-zero process exit', () => {
  const ok = runCommand('failing-command', 'Failure', {
    execute: () => { throw new Error('expected test failure') },
    logger: silent,
  })
  assert.equal(ok, false)
  assert.equal(process.exitCode, 1)
})
