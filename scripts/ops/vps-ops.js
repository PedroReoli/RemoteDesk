import readline from 'node:readline'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { c } from '../cli/colors.js'
import { runCommand as executeCommand } from '../cli/run-command.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '../..')

const VPS_REMOTE_DIR = '/opt/services/remotedesk'
const VPS_SSH_KEY = `${process.env.USERPROFILE || process.env.HOME}/.ssh/id_ed25519_hostinger`
const LOCAL_CONFIG_PATH = path.join(projectRoot, '.privado', 'vps-ops.json')
const localConfig = existsSync(LOCAL_CONFIG_PATH)
  ? JSON.parse(readFileSync(LOCAL_CONFIG_PATH, 'utf8'))
  : {}
const VPS_SSH_TARGET = process.env.REMOTEDESK_VPS_SSH_TARGET || localConfig.sshTarget || 'remotedesk-vps'
const COFRE_ENV = process.env.REMOTEDESK_VPS_ENV_FILE || localConfig.envFile || ''
const SAFE_SSH_TARGET = /^(?:[a-zA-Z0-9_][a-zA-Z0-9_-]*@)?[a-zA-Z0-9][a-zA-Z0-9.-]*$/
const BACKUPS_DIR = path.resolve(projectRoot, 'data/backups')
const DEPLOY_COMPOSE = 'docker-compose.yml'
const READY_URL = 'https://desk.reolicodeapi.com/readyz'
const SAFE_IMAGE_NAME = /^[a-z0-9][a-z0-9._/-]*:[a-z0-9][a-z0-9._-]*$/i
const DOCKER_COMPOSE_BIN =
  process.env.REMOTEDESK_VPS_DOCKER_COMPOSE_BIN || 'docker'

function prompt(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  })

  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close()
      resolve(answer.trim())
    })
  })
}

function run(command, label, { dryRun = false } = {}) {
  if (!SAFE_SSH_TARGET.test(VPS_SSH_TARGET)) {
    console.error('Destino SSH inválido. Configure REMOTEDESK_VPS_SSH_TARGET.')
    return false
  }
  return executeCommand(command, label, { cwd: projectRoot, dryRun })
}

function ssh(command, label, options = {}) {
  return run(
    `ssh -i "${VPS_SSH_KEY}" ${VPS_SSH_TARGET} ${JSON.stringify(`cd ${VPS_REMOTE_DIR} && ${command}`)}`,
    label,
    options
  )
}

export function buildDeployCommands({
  composeFile = DEPLOY_COMPOSE,
  url = READY_URL,
} = {}) {
  return [
    `${DOCKER_COMPOSE_BIN} compose -f ${composeFile} build api`,
    `${DOCKER_COMPOSE_BIN} compose -f ${composeFile} up -d --no-deps --no-build api`,
    readinessCommand(url),
  ]
}

export function buildRollbackCommands({ image = '', url = READY_URL } = {}) {
  const target = image.trim()
  if (!target) throw new Error('rollback exige imagem explícita')
  if (!SAFE_IMAGE_NAME.test(target) || target.includes('..')) {
    throw new Error(`unsafe image reference: ${target}`)
  }

  return [
    `${DOCKER_COMPOSE_BIN} tag ${target} remotedesk-api:latest`,
    `${DOCKER_COMPOSE_BIN} compose up -d --no-deps --no-build api`,
    readinessCommand(url),
  ]
}

function readinessCommand(url) {
  return `curl -fsS --max-time 10 --retry 6 --retry-delay 5 --retry-all-errors "${url}"`
}

export function vpsStatus({ dryRun = false } = {}) {
  console.log(`\n  ${c.cyan}▸${c.reset} Verificando status dos containers na VPS...`)
  run(
    `ssh -i "${VPS_SSH_KEY}" ${VPS_SSH_TARGET} "cd ${VPS_REMOTE_DIR} && docker compose ps"`,
    'Status dos Containers na VPS',
    { dryRun }
  )

  console.log(`\n  ${c.cyan}▸${c.reset} Testando endpoint /readyz (HTTPS e Local)...`)
  run(
    `ssh -i "${VPS_SSH_KEY}" ${VPS_SSH_TARGET} "curl -sI https://desk.reolicodeapi.com/readyz || curl -sI http://127.0.0.1:3001/readyz"`,
    'Healthcheck /readyz',
    { dryRun }
  )
}

export function vpsSyncEnv({ dryRun = false } = {}) {
  if (!COFRE_ENV || /["\x60$%!\r\n]/.test(COFRE_ENV) || !existsSync(COFRE_ENV)) {
    console.log(`\n  ${c.red}✖ Configure REMOTEDESK_VPS_ENV_FILE com o caminho do arquivo de ambiente local.${c.reset}`)
    return false
  }
  console.log(`\n  ${c.cyan}▸${c.reset} Enviando .env do cofre para a VPS com permissões restritas...`)
  return run(
    `scp -i "${VPS_SSH_KEY}" "${COFRE_ENV}" ${VPS_SSH_TARGET}:${VPS_REMOTE_DIR}/.env && ssh -i "${VPS_SSH_KEY}" ${VPS_SSH_TARGET} "chmod 600 ${VPS_REMOTE_DIR}/.env"`,
    'Sincronizar .env Seguro do Cofre',
    { dryRun }
  )
}

export function vpsDeploy({ dryRun = false } = {}) {
  const tempDir = path.resolve(projectRoot, '.temp')
  if (!existsSync(tempDir)) mkdirSync(tempDir, { recursive: true })
  const tarFile = path.resolve(tempDir, 'remotedesk-deploy.tar.gz')

  console.log(`\n  ${c.cyan}▸${c.reset} 1/5 Compactando pacotes para deploy (excluindo node_modules/dist)...`)
  const packCmd = `tar -czf "${tarFile}" --exclude="node_modules" --exclude="dist" --exclude=".git" --exclude=".env" --exclude=".env.*" --exclude="*.pem" --exclude="*.key" --exclude="*.pfx" --exclude="*.p12" .dockerignore package.json pnpm-lock.yaml pnpm-workspace.yaml packages/api packages/database packages/shared`
  if (!run(packCmd, 'Gerar pacote compactado', { dryRun })) return false

  console.log(`\n  ${c.cyan}▸${c.reset} 2/5 Enviando arquivos para a VPS via SCP...`)
  const scpCmd = `scp -i "${VPS_SSH_KEY}" "${tarFile}" ${VPS_SSH_TARGET}:${VPS_REMOTE_DIR}/`
  if (!run(scpCmd, 'Upload do pacote via SCP', { dryRun })) return false

  console.log(`\n  ${c.cyan}▸${c.reset} 3/5 Extraindo arquivos na VPS...`)
  if (!ssh('tar -xzf remotedesk-deploy.tar.gz', 'Extração na VPS', { dryRun })) return false

  console.log(`\n  ${c.cyan}▸${c.reset} 4/5 Construindo imagem e validando prontidão...`)
  const [buildCmd, apiCmd, healthCmd] = buildDeployCommands()
  if (!ssh(buildCmd, 'Build Docker', { dryRun })) return false
  if (!ssh(apiCmd, 'Subir API', { dryRun })) return false
  if (!run(healthCmd, 'Healthcheck /readyz', { dryRun })) return false

  console.log(`\n  ${c.cyan}▸${c.reset} 5/5 Deploy pronto para fiscalização.${c.reset}`)
  return true
}

export function vpsRollback({ image = process.env.REMOTEDESK_ROLLBACK_IMAGE || '', dryRun = false } = {}) {
  let commands
  try {
    commands = buildRollbackCommands({ image })
  } catch (error) {
    console.log(`\n  ${c.red}✖ ${error.message}${c.reset}`)
    process.exitCode = 1
    return false
  }

  console.log(`\n  ${c.yellow}▸ Rollback explícito para ${image.trim()} (banco preservado).${c.reset}`)
  for (const [index, command] of commands.entries()) {
    const label = ['Retag da imagem', 'Reiniciar API', 'Healthcheck /readyz'][index]
    const runner = index === commands.length - 1 ? run : ssh
    if (!runner(command, label, { dryRun })) return false
  }
  return true
}

export function vpsMigrate({ dryRun = false } = {}) {
  console.log(`\n  ${c.yellow}▸${c.reset} Executando Prisma Migrate Deploy no PostgreSQL da VPS...`)
  return run(
    `ssh -i "${VPS_SSH_KEY}" ${VPS_SSH_TARGET} "cd ${VPS_REMOTE_DIR} && docker compose --profile maintenance run --rm migrate"`,
    'Prisma Migrate Deploy (VPS)',
    { dryRun }
  )
}

export function vpsBackupDb({ dryRun = false } = {}) {
  if (!existsSync(BACKUPS_DIR)) mkdirSync(BACKUPS_DIR, { recursive: true })
  const timestamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14)
  const remoteDump = `/tmp/backup_remotedesk_${timestamp}.dump`
  const localDump = path.resolve(BACKUPS_DIR, `backup_remotedesk_${timestamp}.dump`)

  console.log(`\n  ${c.yellow}▸${c.reset} 1/2 Gerando dump do PostgreSQL na VPS...`)
  const dumpCmd = `ssh -i "${VPS_SSH_KEY}" ${VPS_SSH_TARGET} "docker exec remotedesk-postgres pg_dump -U remotedesk -F c -b -f ${remoteDump} remotedesk && docker cp remotedesk-postgres:${remoteDump} ${remoteDump} && docker exec remotedesk-postgres rm -f ${remoteDump}"`
  if (!run(dumpCmd, 'Gerar pg_dump na VPS', { dryRun })) return false

  console.log(`\n  ${c.yellow}▸${c.reset} 2/2 Baixando backup para ${localDump}...`)
  const downloadCmd = `scp -i "${VPS_SSH_KEY}" ${VPS_SSH_TARGET}:${remoteDump} "${localDump}" && ssh -i "${VPS_SSH_KEY}" ${VPS_SSH_TARGET} "rm -f ${remoteDump}"`
  return run(downloadCmd, 'Download do backup localmente', { dryRun })
}

export function vpsLogs({ dryRun = false } = {}) {
  console.log(`\n  ${c.cyan}▸${c.reset} Conectando aos logs em tempo real da API (Ctrl+C para sair)...`)
  return run(
    `ssh -t -i "${VPS_SSH_KEY}" ${VPS_SSH_TARGET} "cd ${VPS_REMOTE_DIR} && docker compose logs -f --tail 100 api"`,
    'Logs da API em tempo real',
    { dryRun }
  )
}

export function vpsUploadInstaller({ dryRun = false, installerPath } = {}) {
  const nsisDir = path.resolve(projectRoot, 'apps/desktop/src-tauri/target/release/bundle/nsis')
  const { version } = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Versão do instalador inválida')
  const filename = `Domus RemoteDesk_${version}_x64-setup.exe`
  const file = path.resolve(installerPath ?? path.join(nsisDir, filename))
  if (path.basename(file) !== filename || !existsSync(file) || !statSync(file).isFile()) {
    console.log(`\n  ${c.red}✖ Instalador da versão ${version} não encontrado:${c.reset} ${file}`)
    return false
  }
  const sidecar = `${file}.sig`
  const signingKey = path.join(projectRoot, 'apps/desktop/src-tauri/keys/update.pub')
  if (existsSync(signingKey) && !existsSync(sidecar)) {
    throw new Error('O instalador oficial da versão atual precisa de uma assinatura .sig.')
  }
  if (existsSync(sidecar)) {
    const stat = statSync(sidecar)
    if (!stat.isFile() || stat.size > 4096 || !/^[A-Za-z0-9+/=]{80,4096}$/.test(readFileSync(sidecar, 'utf8').trim())) {
      throw new Error('Assinatura .sig inválida')
    }
    if (!publishDownload(sidecar, `${filename}.sig`, { dryRun })) return false
  }
  return publishDownload(file, filename, { dryRun })
}

function publishDownload(file, filename, { dryRun }) {
  const digest = createHash('sha256').update(readFileSync(file)).digest('hex')
  const staging = `downloads/.remotedesk-${randomUUID()}.upload`
  if (!run(
    `scp -i "${VPS_SSH_KEY}" "${file}" ${VPS_SSH_TARGET}:${VPS_REMOTE_DIR}/${staging}`,
    'Upload do Instalador para VPS',
    { dryRun }
  )) return false
  const published = `downloads/${filename}`
  return ssh([
    `echo '${digest}  ${staging}' | sha256sum -c -`,
    `chmod 644 ${staging}`,
    `mv -T -n -- ${staging} '${published}'`,
    `echo '${digest}  ${published}' | sha256sum -c -`,
    `rm -f -- ${staging}`,
  ].join(' && '),
    'Verificar SHA-256 e publicar instalador', { dryRun })
}

export function vpsRestart({ dryRun = false } = {}) {
  console.log(`\n  ${c.yellow}▸${c.reset} Reiniciando container da API na VPS...`)
  return run(
    `ssh -i "${VPS_SSH_KEY}" ${VPS_SSH_TARGET} "cd ${VPS_REMOTE_DIR} && docker compose restart api"`,
    'Reiniciar API RemoteDesk',
    { dryRun }
  )
}

export async function handleVpsSubmenu() {
  console.log(`\n  ${c.bold}${c.brightCyan}SUBMENU: OPERAÇÕES DA API & VPS (HOSTINGER)${c.reset}`)
  console.log(`  ${c.dim}────────────────────────────────────────────${c.reset}`)
  console.log(`  ${c.bold}[1]${c.reset} Verificar status dos containers e /readyz`)
  console.log(`  ${c.bold}[2]${c.reset} Deploy completo da API na VPS (Sync + Build + Up)`)
  console.log(`  ${c.bold}[3]${c.reset} Executar Migrations do Prisma no banco da VPS`)
  console.log(`  ${c.bold}[4]${c.reset} Fazer backup do banco PostgreSQL da VPS (Download local)`)
  console.log(`  ${c.bold}[5]${c.reset} Sincronizar .env seguro local para a VPS`)
  console.log(`  ${c.bold}[6]${c.reset} Ver logs da API em tempo real (docker logs)`)
  console.log(`  ${c.bold}[7]${c.reset} Reiniciar serviço da API`)
  console.log(`  ${c.bold}[8]${c.reset} Publicar instalador .exe da versão atual na VPS (/downloads)`)
  console.log(`  ${c.bold}[9]${c.reset} Rollback da API para imagem explícita (banco preservado)`)
  console.log(`  ${c.bold}[0]${c.reset} Voltar ao menu principal`)
  console.log('')

  const sub = await prompt(`  ${c.cyan}▸${c.reset} Escolha [1]: `) || '1'
  switch (sub) {
    case '1':
      vpsStatus()
      break
    case '2':
      vpsDeploy()
      break
    case '3':
      vpsMigrate()
      break
    case '4':
      vpsBackupDb()
      break
    case '5':
      vpsSyncEnv()
      break
    case '6':
      vpsLogs()
      break
    case '7':
      vpsRestart()
      break
    case '8':
      vpsUploadInstaller()
      break
    case '9':
      vpsRollback()
      break
    default:
      break
  }
}

if (process.argv[1] && (process.argv[1].endsWith('vps-ops.js') || process.argv[1].endsWith('vps-ops.mjs'))) {
  handleVpsSubmenu().catch((err) => {
    console.error(`\n  ${c.red}✖ Erro: ${err.message}${c.reset}\n`)
    process.exit(1)
  })
}
