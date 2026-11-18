import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { copyFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const output = join(root, 'dist')
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')

rmSync(output, { recursive: true, force: true })
const result = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.build.json'], {
  cwd: root,
  stdio: 'inherit',
})
if (result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)

const buildInfoSrc = join(root, 'src/build-info.json')
if (existsSync(buildInfoSrc)) {
  copyFileSync(buildInfoSrc, join(output, 'build-info.json'))
}

function authoredFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? authoredFiles(path) : [path]
  })
}

const leakedTests = authoredFiles(output)
  .map(file => relative(output, file).replaceAll('\\', '/'))
  .filter(file => file.startsWith('test/') || file.includes('/test/') || file.endsWith('.test.js'))
if (leakedTests.length > 0) {
  throw new Error(`O build da API publicou arquivos de teste: ${leakedTests.join(', ')}`)
}
