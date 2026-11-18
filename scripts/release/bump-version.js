import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

const targetArg = process.argv[2]?.trim() || 'patch'

function parseSemver(version) {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/)
  if (!match) throw new Error(`Versão inválida: ${version}`)
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4],
    build: match[5],
  }
}

function computeNextVersion(current, target) {
  const parsed = parseSemver(current)
  if (target === 'major') {
    return `${parsed.major + 1}.0.0`
  }
  if (target === 'minor') {
    return `${parsed.major}.${parsed.minor + 1}.0`
  }
  if (target === 'patch') {
    return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`
  }
  if (/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(target)) {
    return target
  }
  throw new Error(`Alvo de versão desconhecido: ${target}. Use 'patch', 'minor', 'major' ou uma versão semver explícita.`)
}

const rootPkgPath = join(root, 'package.json')
const currentPkg = JSON.parse(readFileSync(rootPkgPath, 'utf8'))
const currentVersion = currentPkg.version
const nextVersion = computeNextVersion(currentVersion, targetArg)
const buildTimestamp = new Date().toISOString()
const buildDate = buildTimestamp.slice(0, 10)

console.log(`\n  ▸ Atualizando versão: ${currentVersion} → ${nextVersion} (${buildDate})...`)

// 1. Package JSONs (5 arquivos)
const packageFiles = [
  'package.json',
  'apps/desktop/package.json',
  'packages/api/package.json',
  'packages/database/package.json',
  'packages/shared/package.json',
]

for (const rel of packageFiles) {
  const p = join(root, rel)
  const json = JSON.parse(readFileSync(p, 'utf8'))
  json.version = nextVersion
  writeFileSync(p, JSON.stringify(json, null, 2) + '\n', 'utf8')
  console.log(`    ✔ ${rel}`)
}

// 2. Tauri conf JSON
const tauriPath = join(root, 'apps/desktop/src-tauri/tauri.conf.json')
const tauriJson = JSON.parse(readFileSync(tauriPath, 'utf8'))
tauriJson.version = nextVersion
writeFileSync(tauriPath, JSON.stringify(tauriJson, null, 2) + '\n', 'utf8')
console.log('    ✔ apps/desktop/src-tauri/tauri.conf.json')

// 3. Cargo.toml
const cargoPath = join(root, 'apps/desktop/src-tauri/Cargo.toml')
const cargoContent = readFileSync(cargoPath, 'utf8')
const updatedCargo = cargoContent.replace(/^version\s*=\s*"[^"]+"/m, `version = "${nextVersion}"`)
writeFileSync(cargoPath, updatedCargo, 'utf8')
console.log('    ✔ apps/desktop/src-tauri/Cargo.toml')

// 4. Superfícies de código autoradas (4 arquivos)
const surfaces = [
  { file: 'packages/api/src/server.ts', pattern: /export const API_VERSION = '([^']+)'/, repl: `export const API_VERSION = '${nextVersion}'` },
  { file: 'apps/desktop/src/App.tsx', pattern: /const APP_VERSION = '([^']+)'/, repl: `const APP_VERSION = '${nextVersion}'` },
  { file: 'apps/desktop/src/SupportApp.tsx', pattern: /const APP_VERSION = '([^']+)'/, repl: `const APP_VERSION = '${nextVersion}'` },
  { file: 'scripts/cli/banner.js', pattern: /version = '([^']+)'/, repl: `version = '${nextVersion}'` },
]

for (const surface of surfaces) {
  const p = join(root, surface.file)
  const content = readFileSync(p, 'utf8')
  const updated = content.replace(surface.pattern, surface.repl)
  writeFileSync(p, updated, 'utf8')
  console.log(`    ✔ ${surface.file}`)
}

// 5. Metadados de build-info
const buildInfo = {
  version: nextVersion,
  buildDate,
  buildTimestamp,
  channel: 'stable',
  platform: 'windows-x64',
  productName: 'Domus RemoteDesk',
}
const buildInfoPath = join(root, 'packages/api/src/build-info.json')
writeFileSync(buildInfoPath, JSON.stringify(buildInfo, null, 2) + '\n', 'utf8')
console.log('    ✔ packages/api/src/build-info.json')

// 6. Validação estrita via check-versions
console.log('\n  ▸ Validando consistência com check-versions.js...')
try {
  execFileSync('node', ['scripts/quality/check-versions.js'], { cwd: root, stdio: 'inherit' })
  console.log(`\n  ✔ Versão ${nextVersion} aplicada e validada com sucesso em todos os 11 arquivos!`)
} catch (e) {
  console.error('\n  ✖ Falha na validação de versões:', e.message)
  process.exit(1)
}
