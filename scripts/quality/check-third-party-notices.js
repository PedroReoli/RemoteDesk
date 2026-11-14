import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = path => readFileSync(join(root, path), 'utf8')
const notices = read('THIRD-PARTY-NOTICES.md')
const tauri = JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json'))
if (tauri.bundle?.resources?.['../../../THIRD-PARTY-NOTICES.md'] !== 'THIRD-PARTY-NOTICES.md') {
  throw new Error('O bundle Tauri deve distribuir o aviso de terceiros na raiz dos recursos.')
}

const manifests = [
  'apps/desktop/package.json',
  'packages/api/package.json',
  'packages/database/package.json',
  'packages/shared/package.json',
]
const npmRuntime = manifests.flatMap(path => {
  const manifest = JSON.parse(read(path))
  return Object.keys(manifest.dependencies ?? {}).filter(name => !name.startsWith('@remotedesk/'))
})

const cargo = read('apps/desktop/src-tauri/Cargo.toml')
const cargoSections = [
  cargo.match(/\[build-dependencies\]([\s\S]*?)\n\[/)?.[1] ?? '',
  cargo.match(/\[dependencies\]([\s\S]*?)\n\[/)?.[1] ?? '',
  cargo.match(/\[target\.'cfg\(windows\)'\.dependencies\]([\s\S]*?)\n\[/)?.[1] ?? '',
]
const cargoDirect = cargoSections.flatMap(section => [...section.matchAll(/^([\w-]+)\s*=/gm)].map(match => match[1]))

const missing = [...new Set([...npmRuntime, ...cargoDirect])]
  .filter(name => !notices.includes(`\`${name}\``))
if (missing.length > 0) throw new Error(`Dependências diretas ausentes em THIRD-PARTY-NOTICES.md: ${missing.join(', ')}`)
if (notices.includes('`zod`')) throw new Error('THIRD-PARTY-NOTICES.md ainda declara a dependência removida zod.')
if (!notices.includes('não** fazem parte da implantação atual')) {
  throw new Error('O aviso deve afirmar que os containers AGPL legados não integram a implantação atual.')
}

console.log(`${npmRuntime.length} dependências Node e ${cargoDirect.length} dependências Rust diretas cobertas pelos avisos.`)
