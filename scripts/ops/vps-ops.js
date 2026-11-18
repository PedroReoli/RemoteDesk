import readline from 'node:readline'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { c } from '../cli/colors.js'
import { runCommand as executeCommand } from '../cli/run-command.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '../..')

const VPS_REMOTE_DIR = '/opt/services/remotedesk'
const VPS_SSH_KEY = `${process.env.USERPROFILE || process.env.HOME}/.ssh/id_ed25519_hostinger`
const COFRE_ENV = 'E:\\AI_HUB\\cofre\\remotedesk.env'
const BACKUPS_DIR = path.resolve(projectRoot, 'data/backups')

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
  return executeCommand(command, label, { cwd: projectRoot, dryRun })
}

export function vpsStatus({ dryRun = false } = {}) {
  console.log(`\n  ${c.cyan}▸${c.reset} Verificando status dos containers na VPS...`)
  run(
    `ssh -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com "cd ${VPS_REMOTE_DIR} && docker compose ps"`,
    'Status dos Containers na VPS',
    { dryRun }
  )

  console.log(`\n  ${c.cyan}▸${c.reset} Testando endpoint /readyz (HTTPS e Local)...`)
  run(
    `ssh -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com "curl -sI https://desk.reolicodeapi.com/readyz || curl -sI http://127.0.0.1:3001/readyz"`,
    'Healthcheck /readyz',
    { dryRun }
  )
}

export function vpsSyncEnv({ dryRun = false } = {}) {
  if (!existsSync(COFRE_ENV)) {
    console.log(`\n  ${c.red}✖ Arquivo do cofre não encontrado:${c.reset} ${COFRE_ENV}`)
    return false
  }
  console.log(`\n  ${c.cyan}▸${c.reset} Enviando .env do cofre para a VPS com permissões restritas...`)
  return run(
    `scp -i "${VPS_SSH_KEY}" "${COFRE_ENV}" root@desk.reolicodeapi.com:${VPS_REMOTE_DIR}/.env && ssh -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com "chmod 600 ${VPS_REMOTE_DIR}/.env"`,
    'Sincronizar .env Seguro do Cofre',
    { dryRun }
  )
}

export function vpsDeploy({ dryRun = false } = {}) {
  const tempDir = path.resolve(projectRoot, '.temp')
  if (!existsSync(tempDir)) mkdirSync(tempDir, { recursive: true })
  const tarFile = path.resolve(tempDir, 'remotedesk-deploy.tar.gz')

  console.log(`\n  ${c.cyan}▸${c.reset} 1/4 Compactando pacotes para deploy (excluindo node_modules/dist)...`)
  const packCmd = `tar -czf "${tarFile}" --exclude="node_modules" --exclude="dist" --exclude=".git" package.json pnpm-lock.yaml pnpm-workspace.yaml packages/api packages/database packages/shared infra/docker/docker-compose.vps-traefik.yml`
  if (!run(packCmd, 'Gerar pacote compactado', { dryRun })) return false

  console.log(`\n  ${c.cyan}▸${c.reset} 2/4 Enviando arquivos para a VPS via SCP...`)
  const scpCmd = `scp -i "${VPS_SSH_KEY}" "${tarFile}" root@desk.reolicodeapi.com:${VPS_REMOTE_DIR}/`
  if (!run(scpCmd, 'Upload do pacote via SCP', { dryRun })) return false

  console.log(`\n  ${c.cyan}▸${c.reset} 3/4 Extraindo arquivos na VPS...`)
  const extractCmd = `ssh -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com "cd ${VPS_REMOTE_DIR} && tar -xzf remotedesk-deploy.tar.gz && cp infra/docker/docker-compose.vps-traefik.yml docker-compose.yml"`
  if (!run(extractCmd, 'Extração na VPS', { dryRun })) return false

  console.log(`\n  ${c.cyan}▸${c.reset} 4/4 Construindo imagem Docker e reiniciando serviço na VPS...`)
  const buildCmd = `ssh -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com "cd ${VPS_REMOTE_DIR} && docker compose build api migrate && docker compose up -d postgres api"`
  return run(buildCmd, 'Build Docker & Reinício na VPS', { dryRun })
}

export function vpsMigrate({ dryRun = false } = {}) {
  console.log(`\n  ${c.yellow}▸${c.reset} Executando Prisma Migrate Deploy no PostgreSQL da VPS...`)
  return run(
    `ssh -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com "cd ${VPS_REMOTE_DIR} && docker compose --profile maintenance run --rm migrate"`,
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
  const dumpCmd = `ssh -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com "docker exec remotedesk-postgres pg_dump -U remotedesk -F c -b -f ${remoteDump} remotedesk && docker cp remotedesk-postgres:${remoteDump} ${remoteDump} && docker exec remotedesk-postgres rm -f ${remoteDump}"`
  if (!run(dumpCmd, 'Gerar pg_dump na VPS', { dryRun })) return false

  console.log(`\n  ${c.yellow}▸${c.reset} 2/2 Baixando backup para ${localDump}...`)
  const downloadCmd = `scp -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com:${remoteDump} "${localDump}" && ssh -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com "rm -f ${remoteDump}"`
  return run(downloadCmd, 'Download do backup localmente', { dryRun })
}

export function vpsLogs({ dryRun = false } = {}) {
  console.log(`\n  ${c.cyan}▸${c.reset} Conectando aos logs em tempo real da API (Ctrl+C para sair)...`)
  return run(
    `ssh -t -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com "cd ${VPS_REMOTE_DIR} && docker compose logs -f --tail 100 api"`,
    'Logs da API em tempo real',
    { dryRun }
  )
}

export function vpsUploadInstaller({ dryRun = false } = {}) {
  const nsisDir = path.resolve(projectRoot, 'apps/desktop/src-tauri/target/release/bundle/nsis')
  if (!existsSync(nsisDir)) {
    console.log(`\n  ${c.red}✖ Diretório do bundle NSIS não encontrado:${c.reset} ${nsisDir}`)
    return false
  }
  const files = readdirSync(nsisDir)
    .filter((f) => f.endsWith('.exe'))
    .sort()
    .reverse()
  if (!files.length) {
    console.log(`\n  ${c.red}✖ Nenhum instalador .exe encontrado em:${c.reset} ${nsisDir}`)
    return false
  }
  const installerFile = path.resolve(nsisDir, files[0])
  console.log(`\n  ${c.cyan}▸${c.reset} Enviando instalador (${files[0]}) para VPS (/opt/services/remotedesk/downloads/)...`)
  return run(
    `scp -i "${VPS_SSH_KEY}" "${installerFile}" root@desk.reolicodeapi.com:${VPS_REMOTE_DIR}/downloads/`,
    'Upload do Instalador para VPS',
    { dryRun }
  )
}

export function vpsRestart({ dryRun = false } = {}) {
  console.log(`\n  ${c.yellow}▸${c.reset} Reiniciando container da API na VPS...`)
  return run(
    `ssh -i "${VPS_SSH_KEY}" root@desk.reolicodeapi.com "cd ${VPS_REMOTE_DIR} && docker compose restart api"`,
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
  console.log(`  ${c.bold}[5]${c.reset} Sincronizar .env seguro do Cofre (E:\\AI_HUB\\cofre) para a VPS`)
  console.log(`  ${c.bold}[6]${c.reset} Ver logs da API em tempo real (docker logs)`)
  console.log(`  ${c.bold}[7]${c.reset} Reiniciar serviço da API`)
  console.log(`  ${c.bold}[8]${c.reset} Enviar instalador .exe mais recente para VPS (/downloads)`)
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
