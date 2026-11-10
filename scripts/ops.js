import { execSync } from 'child_process'
import readline from 'readline'
import path from 'path'
import { fileURLToPath } from 'url'
import { c } from './cli/colors.js'
import { renderOpsBanner } from './cli/banner.js'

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
  console.log(`\n  ${c.cyan}▸${c.reset} ${c.bold}${label}${c.reset}`)
  if (dryRun) {
    console.log(`    ${c.yellow}[DRY-RUN] Comando que seria executado: ${command}${c.reset}\n`)
    return
  }
  const startTime = Date.now()
  try {
    execSync(command, {
      cwd: projectRoot,
      stdio: 'inherit',
    })
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
    console.log(`\n  ${c.green}✔${c.reset} ${c.bold}Concluído com sucesso${c.reset} em ${c.white}${elapsed}s${c.reset}\n`)
  } catch (error) {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
    console.log(`\n  ${c.red}✖${c.reset} ${c.bold}${label}${c.reset} falhou após ${c.white}${elapsed}s${c.reset}\n`)
  }
}

async function handleBuildSubmenu() {
  console.log(`\n  ${c.bold}${c.magenta}SUBMENU: BUILDS DO PROJETO${c.reset}`)
  console.log(`  ${c.dim}────────────────────────────────────────────${c.reset}`)
  console.log(`  ${c.bold}[1]${c.reset} Build App Desktop (Tauri executável / instalador)`)
  console.log(`  ${c.bold}[2]${c.reset} Build Backend API (TypeScript compilation)`)
  console.log(`  ${c.bold}[3]${c.reset} Build Completo de todos os workspaces`)
  console.log(`  ${c.bold}[0]${c.reset} Voltar ao menu principal`)
  console.log('')

  const sub = await prompt(`  ${c.cyan}▸${c.reset} Escolha [1]: `) || '1'
  if (sub === '1') {
    runCommand('pnpm --filter @remotedesk/desktop build', 'Build Desktop Tauri')
  } else if (sub === '2') {
    runCommand('pnpm --filter @remotedesk/api build', 'Build Backend API')
  } else if (sub === '3') {
    runCommand('pnpm -r run build', 'Build Geral do Monorepo')
  }
}

async function handleDatabaseSubmenu() {
  console.log(`\n  ${c.bold}${c.yellow}SUBMENU: BANCO DE DADOS & BACKUPS${c.reset}`)
  console.log(`  ${c.dim}────────────────────────────────────────────${c.reset}`)
  console.log(`  ${c.bold}[1]${c.reset} Gerar Backup (.sql.gz) fora do repositório`)
  console.log(`  ${c.bold}[2]${c.reset} Executar Migrations do Prisma`)
  console.log(`  ${c.bold}[3]${c.reset} Abrir Prisma Studio`)
  console.log(`  ${c.bold}[0]${c.reset} Voltar ao menu principal`)
  console.log('')

  const sub = await prompt(`  ${c.cyan}▸${c.reset} Escolha [1]: `) || '1'
  if (sub === '1') {
    runCommand('node packages/database/scripts/backup.js', 'Backup Banco de Dados (PostgreSQL)')
  } else if (sub === '2') {
    runCommand('pnpm --filter @remotedesk/database prisma migrate deploy', 'Prisma Migrate Deploy')
  } else if (sub === '3') {
    runCommand('pnpm --filter @remotedesk/database prisma studio', 'Prisma Studio')
  }
}

async function handleDiagnosticsSubmenu() {
  console.log(`\n  ${c.bold}${c.cyan}SUBMENU: DIAGNÓSTICOS & CONECTIVIDADE${c.reset}`)
  console.log(`  ${c.dim}────────────────────────────────────────────${c.reset}`)
  console.log(`  ${c.bold}[1]${c.reset} Validar tipagem e linting de todo o monorepo`)
  console.log(`  ${c.bold}[2]${c.reset} Auditar teto de 750 linhas por arquivo`)
  console.log(`  ${c.bold}[3]${c.reset} Testar portas e latência da VPS Hostinger`)
  console.log(`  ${c.bold}[0]${c.reset} Voltar ao menu principal`)
  console.log('')

  const sub = await prompt(`  ${c.cyan}▸${c.reset} Escolha [1]: `) || '1'
  if (sub === '1') {
    runCommand('pnpm typecheck && pnpm lint', 'Diagnóstico Typecheck & Lint')
  } else if (sub === '2') {
    runCommand('node scripts/quality/check-lines.js', 'Auditoria de Linhas de Código')
  } else if (sub === '3') {
    runCommand('node scripts/ops/diagnostics-vps.js', 'Diagnóstico VPS & Portas')
  }
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run')
  renderOpsBanner()

  console.log(`  ${c.bold}${c.cyan}[1]${c.reset}  ${c.white}DEV AMBIENTE${c.reset}         ${c.dim}→${c.reset} Subir Desktop + API ${c.green}${c.bold}[PADRÃO SEGURO / ENTER]${c.reset}`)
  console.log(`  ${c.bold}${c.magenta}[2]${c.reset}  ${c.white}BUILDS DO PROJETO${c.reset}    ${c.dim}→${c.reset} Compilar App Desktop ou API`)
  console.log(`  ${c.bold}${c.yellow}[3]${c.reset}  ${c.white}BANCO & BACKUPS${c.reset}      ${c.dim}→${c.reset} Backups seguros e migrations`)
  console.log(`  ${c.bold}${c.blue}[4]${c.reset}  ${c.white}TESTES AUTOMATIZADOS${c.reset} ${c.dim}→${c.reset} Executar Vitest e Cargo test`)
  console.log(`  ${c.bold}${c.gray}[5]${c.reset}  ${c.white}DIAGNÓSTICOS & SAÚDE${c.reset} ${c.dim}→${c.reset} Tipos, linhas, VPS e portas`)
  console.log(`  ${c.bold}${c.red}[6]${c.reset}  ${c.white}DEPLOY NA VPS${c.reset}        ${c.dim}→${c.reset} Deploy atômico na Hostinger (Exige confirmação)`)
  console.log(`  ${c.bold}${c.white}[7]${c.reset}  ${c.white}LIMPAR CACHES${c.reset}        ${c.dim}→${c.reset} Limpar build de Rust, Vite e node_modules`)
  console.log('')
  console.log(`  ${c.dim}[Enter] Seleciona [1] Dev Ambiente (Seguro)${c.reset}`)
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
      runCommand('pnpm dev:desktop', 'Iniciar Ambiente de Desenvolvimento')
      break
    case '2':
      await handleBuildSubmenu()
      break
    case '3':
      await handleDatabaseSubmenu()
      break
    case '4':
      runCommand('pnpm test', 'Execução de Testes Automatizados')
      break
    case '5':
      await handleDiagnosticsSubmenu()
      break
    case '6':
      console.log(`\n  ${c.red}${c.bold}ATENÇÃO: Ação de Deploy na VPS em Produção!${c.reset}`)
      const confirm = await prompt(`  Digite 'DEPLOY' para confirmar a execução: `)
      if (confirm === 'DEPLOY') {
        runCommand('node scripts/ops/deploy-vps.js', 'Deploy na VPS Hostinger')
      } else {
        console.log(`  ${c.dim}Deploy cancelado pelo usuário.${c.reset}\n`)
      }
      break
    case '7':
      runCommand('git clean -fdX -e !.env*', 'Limpar Caches Locais')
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
