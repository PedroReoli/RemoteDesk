import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const packageFiles = [
  'package.json',
  'apps/desktop/package.json',
  'packages/api/package.json',
  'packages/database/package.json',
  'packages/shared/package.json',
]
const versions = packageFiles.map(file => {
  const value = JSON.parse(readFileSync(join(root, file), 'utf8'))
  if (typeof value.version !== 'string') throw new Error(`${file} não possui version.`)
  return { file, version: value.version }
})
const tauriFile = 'apps/desktop/src-tauri/tauri.conf.json'
const tauri = JSON.parse(readFileSync(join(root, tauriFile), 'utf8'))
versions.push({ file: tauriFile, version: tauri.version })

const cargoFile = 'apps/desktop/src-tauri/Cargo.toml'
const cargo = readFileSync(join(root, cargoFile), 'utf8')
const cargoVersion = cargo.match(/^version\s*=\s*"([^"]+)"/m)?.[1]
if (!cargoVersion) throw new Error(`${cargoFile} não possui version no pacote.`)
versions.push({ file: cargoFile, version: cargoVersion })

const expected = versions[0].version
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(expected)) {
  throw new Error(`Versão raiz não é SemVer válida: ${expected}`)
}
const mismatches = versions.filter(entry => entry.version !== expected)
if (mismatches.length) {
  throw new Error(`Versões divergentes de ${expected}: ${mismatches.map(entry => `${entry.file}=${entry.version}`).join(', ')}`)
}
if (tauri.identifier !== 'com.domus.remotedesk') {
  throw new Error('O identificador com.domus.remotedesk deve permanecer estável para upgrades Windows.')
}
if (tauri.bundle?.windows?.allowDowngrades !== false || tauri.bundle?.windows?.nsis?.installMode !== 'currentUser') {
  throw new Error('O NSIS deve manter currentUser e bloquear downgrades.')
}

const workflowDirectory = join(root, '.github', 'workflows')
const actionReferences = []
for (const file of readdirSync(workflowDirectory).filter(file => file.endsWith('.yml') || file.endsWith('.yaml'))) {
  const content = readFileSync(join(workflowDirectory, file), 'utf8')
  for (const match of content.matchAll(/^\s*(?:-\s*)?uses:\s*["']?([^\s#"']+)/gm)) {
    const action = match[1]
    if (action.startsWith('./') || action.startsWith('docker://')) continue
    const separator = action.lastIndexOf('@')
    const reference = separator >= 0 ? action.slice(separator + 1) : ''
    if (!/^[0-9a-f]{40}$/.test(reference)) {
      throw new Error(`${file} deve fixar ${action} em um SHA Git completo de 40 caracteres.`)
    }
    actionReferences.push(action)
  }
}

console.log(`Versão ${expected} consistente em ${versions.length} manifests; identificador e política NSIS estáveis; ${actionReferences.length} actions fixadas por SHA.`)
