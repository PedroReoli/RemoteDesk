import readline from 'readline'
import path from 'path'
import { fileURLToPath } from 'url'
import { c } from './cli/colors.js'
import { renderOpsBanner } from './cli/banner.js'
import { runCommand as executeCommand } from './cli/run-command.js'
import { handleVpsSubmenu } from './ops/vps-ops.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')

// Padrão seguro de seleção no Enter (Opção [1] Dev Ambiente)
const defaultChoice = '1'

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

function runCommand(command, label, { dryRun = false } = {}) {
  return executeCommand(command, label, { cwd: projectRoot, dryRun })
}

async function handleBuildSubmenu() {
  console.log(`\n  ${c.bold}${c.magenta}SUBMENU: BUILDS DO PROJETO${c.reset}`)
  console.log(`  ${c.dim}────────────────────────────────────────────${c.reset}`)
  console.log(`  ${c.bold}[1]${c.reset} Gerar instalador NSIS com Tauri (somente Windows)`)
  console.log(`  ${c.bold}[2]${c.reset} Build dos assets frontend`)
  console.log(`  ${c.bold}[3]${c.reset} Build Backend API (TypeScript compilation)`)
  console.log(`  ${c.bold}[4]${c.reset} Build Completo de todos os workspaces`)
  console.log(`  ${c.bold}[0]${c.reset} Voltar ao menu principal`)
  console.log('')

  const sub = await prompt(`  ${c.cyan}▸${c.reset} Escolha [1]: `) || '1'
  if (sub === '1') {
    runCommand('node apps/desktop/node_modules/@tauri-apps/cli/tauri.js build --bundles nsis -- --locked', 'Instalador NSIS Tauri')
  } else if (sub === '2') {
    runCommand('pnpm --filter @remotedesk/desktop build', 'Build dos assets frontend')
  } else if (sub === '3') {
    runCommand('pnpm --filter @remotedesk/api build', 'Build Backend API')
  } else if (sub === '4') {
    runCommand('pnpm -r run build', 'Build Geral do Monorepo')
  }
}

async function handleDatabaseSubmenu() {
  console.log(`\n  ${c.bold}${c.yellow}SUBMENU: BANCO DE DADOS & BACKUPS${c.reset}`)
  console.log(`  ${c.dim}────────────────────────────────────────────${c.reset}`)
  console.log(`  ${c.bold}[1]${c.reset} Gerar backup PostgreSQL custom-format fora do repositório`)
  console.log(`  ${c.bold}[2]${c.reset} Restaurar e verificar em banco novo remotedesk_restore_*`)
  console.log(`  ${c.bold}[3]${c.reset} Executar Migrations do Prisma`)
  console.log(`  ${c.bold}[4]${c.reset} Abrir Prisma Studio`)
  console.log(`  ${c.bold}[0]${c.reset} Voltar ao menu principal`)
  console.log('')

  const sub = await prompt(`  ${c.cyan}▸${c.reset} Escolha [1]: `) || '1'
  if (sub === '1') {
    runCommand('node packages/database/scripts/backup.js', 'Backup Banco de Dados (PostgreSQL)')
  } else if (sub === '2') {
    runCommand('node packages/database/scripts/verify-restore.js', 'Restauração isolada e verificação do dump')
  } else if (sub === '3') {
    runCommand('pnpm --filter @remotedesk/database prisma migrate deploy', 'Prisma Migrate Deploy')
  } else if (sub === '4') {
    runCommand('pnpm --filter @remotedesk/database prisma studio', 'Prisma Studio')
  }
}

async function handleDiagnosticsSubmenu() {
  console.log(`\n  ${c.bold}${c.cyan}SUBMENU: DIAGNÓSTICOS & CONECTIVIDADE${c.reset}`)
  console.log(`  ${c.dim}────────────────────────────────────────────${c.reset}`)
  console.log(`  ${c.bold}[1]${c.reset} Validar tipagem e linting de todo o monorepo`)
  console.log(`  ${c.bold}[2]${c.reset} Auditar teto de 750 linhas por arquivo`)
  console.log(`  ${c.bold}[3]${c.reset} Preflight somente leitura do piloto`)
  console.log(`  ${c.bold}[0]${c.reset} Voltar ao menu principal`)
  console.log('')

  const sub = await prompt(`  ${c.cyan}▸${c.reset} Escolha [1]: `) || '1'
  if (sub === '1') {
    runCommand('pnpm typecheck && pnpm lint', 'Diagnóstico Typecheck & Lint')
  } else if (sub === '2') {
    runCommand('node scripts/quality/check-lines.js', 'Auditoria de Linhas de Código')
  } else if (sub === '3') {
    runCommand('node scripts/ops/pilot-preflight.js', 'Preflight do piloto')
  }
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run')
  renderOpsBanner()

  console.log(`  ${c.bold}${c.cyan}[1]${c.reset}  ${c.white}APP DESKTOP (TAURI)${c.reset}  ${c.dim}→${c.reset} Abrir aplicativo + frontend Vite ${c.green}${c.bold}[PADRÃO / ENTER]${c.reset}`)
  console.log(`  ${c.bold}${c.magenta}[2]${c.reset}  ${c.white}BUILDS DO PROJETO${c.reset}    ${c.dim}→${c.reset} Compilar App Desktop ou API`)
  console.log(`  ${c.bold}${c.yellow}[3]${c.reset}  ${c.white}BANCO & BACKUPS${c.reset}      ${c.dim}→${c.reset} Backups seguros e migrations`)
  console.log(`  ${c.bold}${c.blue}[4]${c.reset}  ${c.white}TESTES TYPESCRIPT${c.reset}     ${c.dim}→${c.reset} Executar as suítes dos workspaces pnpm`)
  console.log(`  ${c.bold}${c.gray}[5]${c.reset}  ${c.white}DIAGNÓSTICOS & SAÚDE${c.reset} ${c.dim}→${c.reset} Tipos, linhas e preflight`)
  console.log(`  ${c.bold}${c.yellow}[6]${c.reset}  ${c.white}PREFLIGHT DO PILOTO${c.reset}   ${c.dim}→${c.reset} Verificação somente leitura; não inicia serviços`)
  console.log(`  ${c.bold}${c.brightCyan}[7]${c.reset}  ${c.white}API & VPS HOSTINGER${c.reset}   ${c.dim}→${c.reset} Deploy, migrations, backups e status na VPS`)
  console.log(`  ${c.bold}${c.cyan}[8]${c.reset}  ${c.white}DESIGN SYSTEM (SITE)${c.reset} ${c.dim}→${c.reset} Galeria no navegador; não inicia Tauri (porta 1421)`)
  console.log('')
  console.log(`  ${c.dim}[Enter] Seleciona [1] App Desktop (Tauri + Vite)${c.reset}`)
  console.log(`  ${c.dim}[0]     Sair${c.reset}`)
  console.log(`  ${c.dim}────────────────────────────────────────────────────────────${c.reset}`)
  console.log('')

  if (isDryRun) {
    console.log(`  ${c.yellow}${c.bold}[DRY-RUN DETECTADO]${c.reset} ${c.dim}O menu inicializou corretamente e nenhum comando será disparado.${c.reset}\n`)
    process.exit(0)
  }

  const rawChoice = await prompt(`  ${c.cyan}▸${c.reset} Escolha [${defaultChoice}]: `)
  const choice = rawChoice || defaultChoice

  if (choice === '0') {
    console.log(`\n  ${c.dim}Saindo do Domus Ops...${c.reset}\n`)
    process.exit(0)
  }

  switch (choice) {
    case '1':
      process.env.WEBVIEW2_USER_DATA_FOLDER = path.resolve(
        process.env.LOCALAPPDATA || process.env.TEMP || '',
        'com.domus.remotedesk.dev'
      )
      runCommand('pnpm dev:app', 'Iniciar aplicativo Tauri + frontend Vite')
      break
    case '2':
      await handleBuildSubmenu()
      break
    case '3':
      await handleDatabaseSubmenu()
      break
    case '4':
      runCommand('pnpm test', 'Testes TypeScript dos workspaces')
      break
    case '5':
      await handleDiagnosticsSubmenu()
      break
    case '6':
      runCommand('node scripts/ops/pilot-preflight.js', 'Preflight do piloto')
      break
    case '7':
      await handleVpsSubmenu()
      break
    case '8':
      runCommand('pnpm dev:design-system', 'Abrir Design System no navegador')
      break
    default:
      console.log(`\n  ${c.red}✖ Opção inválida.${c.reset}\n`)
      process.exit(1)
  }
}

main().catch((err) => {
  console.error(`\n  ${c.red}✖ Erro: ${err.message}${c.reset}\n`)
  process.exit(1)
})
