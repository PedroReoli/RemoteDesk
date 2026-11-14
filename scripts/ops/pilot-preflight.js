import { createHash, X509Certificate } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createSecureContext } from 'node:tls'
import { isIP } from 'node:net'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
let blockers = 0
let warnings = 0
const ok = message => console.log(`OK     ${message}`)
const block = message => { blockers += 1; console.log(`BLOCK  ${message}`) }
const warn = message => { warnings += 1; console.log(`WARN   ${message}`) }

function command(name, args = ['--version']) {
  const candidates = process.platform === 'win32' ? [name, `${name}.cmd`, `${name}.exe`] : [name]
  for (const executable of candidates) {
    const viaCmd = process.platform === 'win32' && executable.endsWith('.cmd')
    const program = viaCmd ? (process.env.ComSpec || 'cmd.exe') : executable
    const commandArgs = viaCmd ? ['/d', '/s', '/c', `${executable} ${args.join(' ')}`] : args
    const result = spawnSync(program, commandArgs, { cwd: root, encoding: 'utf8', windowsHide: true })
    if (result.status === 0) return { executable, version: (result.stdout || result.stderr).trim().split(/\r?\n/, 1)[0] }
  }
  return null
}

function configured(name, minimum = 1) {
  const value = process.env[name]?.trim() ?? ''
  const placeholder = /(^|[-_])(change|replace|example)([-_]|$)|^(password|secret)$/i.test(value)
  if (value.length < minimum || placeholder) { block(`${name} ausente, curto ou placeholder`); return false }
  ok(`${name} definido sem exibir o valor`)
  return true
}

function port(name) {
  const value = process.env[name]?.trim() ?? ''
  const number = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1 || number > 65535) {
    block(`${name} deve ser inteiro entre 1 e 65535`)
    return false
  }
  ok(`${name} usa uma porta válida sem exibir o valor`)
  return true
}

console.log('Domus RemoteDesk — preflight somente leitura do piloto\n')

const node = command('node')
node && Number(node.version.match(/\d+/)?.[0]) >= 24 ? ok(`Node ${node.version}`) : block('Node 24 ou superior não encontrado')
const pnpm = command('pnpm')
pnpm && Number(pnpm.version.match(/\d+/)?.[0]) >= 10 ? ok(`pnpm ${pnpm.version}`) : block('pnpm 10 ou superior não encontrado')
const git = command('git')
git ? ok(git.version) : block('Git não encontrado')
const docker = command('docker')
docker ? ok(docker.version) : block('Docker não encontrado; a infraestrutura Compose não pode ser validada')
command('cargo') ? ok('Rust/Cargo disponível para validação nativa') : warn('Rust/Cargo ausente; use o instalador produzido pela CI')
for (const tool of ['psql', 'pg_dump', 'pg_restore', 'createdb']) {
  command(tool) ? ok(`${tool} disponível`) : block(`${tool} não encontrado; backup/restauração não pode ser validado neste host`)
}

for (const relative of [
  'infra/docker/docker-compose.vps.yml',
  'packages/api/Dockerfile',
  'docs/PILOTO-WINDOWS.md',
  'docs/ATUALIZACAO-WINDOWS.md',
  'packages/api/AUTH_BOOTSTRAP.md',
  'packages/api/SIGNALING_RELAY.md',
  'packages/database/scripts/backup.js',
  'packages/database/scripts/verify-restore.js',
]) {
  existsSync(join(root, relative)) ? ok(relative) : block(`arquivo obrigatório ausente: ${relative}`)
}

const composePath = join(root, 'infra/docker/docker-compose.vps.yml')
if (existsSync(composePath)) {
  const composeSource = readFileSync(composePath, 'utf8')
  const internalRelayBind = new RegExp('^\\s+SIGNALING_LISTEN_HOST:\\s+0\\.0\\.0\\.0\\s*$', 'm').test(composeSource)
  const protectedHostPublication = new RegExp('^\\s+-\\s+["\\\']?\\$\\{SIGNALING_BIND_ADDRESS:\\?[^}]+\\}:\\$\\{SIGNALING_PORT:-3002\\}:3002["\\\']?\\s*$', 'm').test(composeSource)
  internalRelayBind
    ? ok('relay do Compose escuta na rede interna do contêiner')
    : block('Compose deve definir SIGNALING_LISTEN_HOST: 0.0.0.0 somente dentro do contêiner')
  protectedHostPublication
    ? ok('porta do relay no host exige SIGNALING_BIND_ADDRESS explícito')
    : block('Compose deve publicar o relay usando SIGNALING_BIND_ADDRESS obrigatório; não exponha 0.0.0.0 no host')
}

const versions = spawnSync(process.execPath, ['scripts/quality/check-versions.js'], {
  cwd: root, encoding: 'utf8', windowsHide: true,
})
versions.status === 0
  ? ok(versions.stdout.trim())
  : block('versão, identificador ou política de upgrade Windows divergente')

const databaseUrlReady = configured('DATABASE_URL', 16)
if (databaseUrlReady) {
  try {
    const database = new URL(process.env.DATABASE_URL)
    if (!['postgres:', 'postgresql:'].includes(database.protocol) || !database.hostname ||
        !database.username || !database.password || database.pathname.length <= 1) throw new Error()
    ok('DATABASE_URL possui protocolo, host, banco, usuário e senha sem exibir credenciais')
  } catch { block('DATABASE_URL não identifica banco, usuário e senha PostgreSQL explícitos') }
}

const postgresPasswordReady = configured('POSTGRES_PASSWORD', 16)
const jwtReady = configured('JWT_SECRET', 32)
const corsReady = configured('CORS_ORIGIN', 8)
const relayBindReady = configured('SIGNALING_BIND_ADDRESS', 7)
const apiPortReady = port('PORT')
const relayPortReady = port('SIGNALING_PORT')
const certConfigured = configured('SIGNALING_TLS_CERT_FILE', 3)
const keyConfigured = configured('SIGNALING_TLS_KEY_FILE', 3)
const environmentReady = [postgresPasswordReady, jwtReady, corsReady, relayBindReady, apiPortReady, relayPortReady, certConfigured, keyConfigured].every(Boolean)

if (corsReady) {
  try {
    const origin = new URL(process.env.CORS_ORIGIN.trim())
    if (origin.origin !== 'http://tauri.localhost' || origin.href !== `${origin.origin}/`) throw new Error()
    ok('CORS_ORIGIN corresponde ao WebView Windows Tauri 2 instalado')
  } catch { block('CORS_ORIGIN do piloto deve ser exatamente http://tauri.localhost; configure a URL HTTPS da API separadamente no cliente') }
}
if (relayBindReady) {
  const address = process.env.SIGNALING_BIND_ADDRESS.trim()
  isIP(address) === 4 && address !== '0.0.0.0'
    ? ok('SIGNALING_BIND_ADDRESS usa uma interface IPv4 específica')
    : block('SIGNALING_BIND_ADDRESS deve ser o IPv4 exato da interface protegida; 0.0.0.0 não é permitido')
}
let tlsFilesReady = true
for (const name of ['SIGNALING_TLS_CERT_FILE', 'SIGNALING_TLS_KEY_FILE']) {
  const path = process.env[name]
  if (path && !existsSync(path)) { block(`${name} aponta para arquivo inexistente`); tlsFilesReady = false }
}
if (certConfigured && keyConfigured && tlsFilesReady) {
  try {
    const certificateBytes = readFileSync(process.env.SIGNALING_TLS_CERT_FILE)
    const keyBytes = readFileSync(process.env.SIGNALING_TLS_KEY_FILE)
    createSecureContext({ cert: certificateBytes, key: keyBytes, minVersion: 'TLSv1.2' })
    const certificate = new X509Certificate(certificateBytes)
    const now = Date.now()
    const validFrom = Date.parse(certificate.validFrom); const validTo = Date.parse(certificate.validTo)
    if (!Number.isFinite(validFrom) || !Number.isFinite(validTo) || validFrom > now || validTo <= now) throw new Error('validity')
    ok(`certificado e chave TLS correspondem; certificado válido até ${certificate.validTo}`)
  } catch (error) {
    block(error instanceof Error && error.message === 'validity' ? 'certificado TLS fora da validade' : 'certificado/chave TLS inválidos ou incompatíveis')
  }
}

if (docker && environmentReady) {
  const compose = spawnSync(docker.executable, ['compose', '-f', 'infra/docker/docker-compose.vps.yml', 'config', '--quiet'], {
    cwd: root, encoding: 'utf8', env: process.env, windowsHide: true,
  })
  compose.status === 0 ? ok('docker compose config') : block('docker compose config falhou; revise variáveis e mounts sem publicar os valores')
}

if (git) {
  const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true })
  if (head.status === 0) ok(`commit identificável: ${head.stdout.trim()}`)
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8', windowsHide: true })
  const changed = status.stdout.trim() ? status.stdout.trim().split(/\r?\n/).length : 0
  changed ? warn(`worktree contém ${changed} caminho(s) alterado(s); o piloto deve usar um commit/artefato identificável`) : ok('worktree limpo')
}

const installerDir = join(root, 'apps/desktop/src-tauri/target/release/bundle/nsis')
const installers = existsSync(installerDir) ? readdirSync(installerDir).filter(name => name.endsWith('-setup.exe')) : []
const desktopConfig = JSON.parse(readFileSync(join(root, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8'))
if (installers.length === 1) {
  const installerPath = join(installerDir, installers[0])
  const bytes = readFileSync(installerPath)
  ok(`instalador local único: ${installers[0]}`)
  installers[0].includes(`_${desktopConfig.version}_`)
    ? ok(`nome do instalador corresponde à versão ${desktopConfig.version}`)
    : block(`instalador local não corresponde à versão ${desktopConfig.version} dos manifests`)
  ok(`SHA-256: ${createHash('sha256').update(bytes).digest('hex').toUpperCase()}`)
  if (process.platform === 'win32') {
    let status = 'indisponível'; let productVersion = ''
    for (const shell of ['pwsh.exe', 'powershell.exe']) {
      const signature = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', '(Get-AuthenticodeSignature -LiteralPath $env:REMOTEDESK_PREFLIGHT_INSTALLER).Status.ToString()'], {
        cwd: root, encoding: 'utf8', windowsHide: true,
        env: { ...process.env, REMOTEDESK_PREFLIGHT_INSTALLER: installerPath },
      })
      const metadata = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', '(Get-Item -LiteralPath $env:REMOTEDESK_PREFLIGHT_INSTALLER).VersionInfo.ProductVersion'], {
        cwd: root, encoding: 'utf8', windowsHide: true,
        env: { ...process.env, REMOTEDESK_PREFLIGHT_INSTALLER: installerPath },
      })
      if (signature.status === 0 && signature.stdout.trim() && metadata.status === 0 && metadata.stdout.trim()) {
        status = signature.stdout.trim(); productVersion = metadata.stdout.trim(); break
      }
    }
    productVersion === desktopConfig.version
      ? ok(`metadado ProductVersion corresponde a ${desktopConfig.version}`)
      : block(`ProductVersion do instalador diverge de ${desktopConfig.version}`)
    status === 'Valid' ? ok('Authenticode válido') : warn(`Authenticode: ${status}; assinatura válida é obrigatória para produção`)
  } else warn('confira Authenticode no Windows conforme docs/PILOTO-WINDOWS.md')
} else {
  warn(`esperado um instalador local; encontrados ${installers.length}. Prefira o artefato da CI do commit escolhido`)
}

console.log(`\nResultado: ${blockers} bloqueio(s), ${warnings} aviso(s). Nenhum serviço foi iniciado e nenhum arquivo foi alterado.`)
process.exitCode = blockers ? 1 : 0
