import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const readJson = path => JSON.parse(readFileSync(join(root, path), 'utf8'))
const capability = readJson('apps/desktop/src-tauri/capabilities/default.json')
const config = readJson('apps/desktop/src-tauri/tauri.conf.json')
const opsSource = readFileSync(join(root, 'scripts/ops.js'), 'utf8')

if (config.build?.beforeDevCommand !== 'pnpm --filter @remotedesk/desktop run dev' ||
    config.build?.beforeBuildCommand !== 'pnpm --filter @remotedesk/desktop run build') {
  throw new Error('Os hooks Tauri devem selecionar explicitamente o pacote desktop.')
}
const lockedBuild = 'node apps/desktop/node_modules/@tauri-apps/cli/tauri.js build --bundles nsis -- --locked'
if (!opsSource.includes(lockedBuild)) {
  throw new Error('O CLI operacional deve usar o build NSIS direto e travado adotado pela CI.')
}

const expectedWindows = ['main']
const expectedPermissions = ['core:event:allow-listen', 'core:event:allow-unlisten']
if (JSON.stringify(capability.windows) !== JSON.stringify(expectedWindows)) {
  throw new Error('A capability padrão deve permanecer limitada à janela main.')
}
if (JSON.stringify([...capability.permissions].sort()) !== JSON.stringify([...expectedPermissions].sort())) {
  throw new Error(`Permissões Tauri divergentes do mínimo necessário: ${capability.permissions.join(', ')}`)
}

const csp = config.app?.security?.csp
if (typeof csp !== 'string') throw new Error('O desktop deve manter uma CSP explícita.')
for (const directive of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-src 'none'"]) {
  if (!csp.includes(directive)) throw new Error(`Diretiva CSP obrigatória ausente: ${directive}`)
}
for (const forbidden of ["script-src 'unsafe-inline'", "script-src 'unsafe-eval'", "style-src 'unsafe-inline'", 'default-src *', 'ws://']) {
  if (csp.includes(forbidden)) throw new Error(`Diretiva CSP insegura: ${forbidden}`)
}

const devCsp = config.app?.security?.devCsp
if (typeof devCsp !== 'string' || !devCsp.includes('ws://localhost:1420')) {
  throw new Error('A CSP de desenvolvimento deve declarar somente o WebSocket local do Vite.')
}

console.log('Capability Tauri mínima e CSP fail-closed verificadas.')
