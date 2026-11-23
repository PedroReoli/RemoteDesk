import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { EventEmitter } from 'node:events'
import { getDevUserDataDir, prepareDesktopEnvironment, launchCompiled } from './desktop-launcher.js'

afterEach(() => { process.exitCode = undefined })
const silent = { log() {}, error() {} }
test('separates dev/preview profiles and prepares only the supplied environment', () => {
  const environment = { LOCALAPPDATA: 'C:/isolated-launcher-test' }
  const dev = getDevUserDataDir({ environment })
  const preview = getDevUserDataDir({ environment, compiled: true })
  assert.notEqual(dev, preview)
  assert.equal(prepareDesktopEnvironment({ environment, logger: silent }), dev)
  assert.equal(environment.WEBVIEW2_USER_DATA_FOLDER, dev)
  assert.throws(() => getDevUserDataDir({ environment: {} }), /indisponíveis/)
})
test('waits for spawn and keeps startup failures visible without claiming a visible window', async () => {
  const child = new EventEmitter(); child.pid = 42
  let settled = false; let options
  const promise = launchCompiled('test-only.exe', { environment: { TEMP: 'C:/isolated-launcher-test' }, logger: silent,
    spawnProcess: (_exe, _args, opts) => { options = opts; return child },
  }).then(value => { settled = true; return value })
  await Promise.resolve(); assert.equal(settled, false)
  assert.equal(options.detached, false); assert.equal(options.stdio, 'inherit')
  child.emit('spawn'); assert.equal(await promise, child)
  child.emit('exit', 1, null); assert.equal(process.exitCode, 1)
})
test('rejects a spawn error rather than printing success with an undefined PID', async () => {
  const child = new EventEmitter()
  const promise = launchCompiled('test-only.exe', { environment: { TEMP: 'C:/isolated-launcher-test' }, logger: silent, spawnProcess: () => child })
  child.emit('error', new Error('fixture-spawn-failure'))
  await assert.rejects(promise, /não iniciado/)
})
