import { execSync } from 'node:child_process'
import { c } from './colors.js'

export function runCommand(command, label, {
  cwd = process.cwd(),
  dryRun = false,
  execute = execSync,
  logger = console,
} = {}) {
  logger.log(`\n  ${c.cyan}▸${c.reset} ${c.bold}${label}${c.reset}`)
  if (dryRun) {
    logger.log(`    ${c.yellow}[DRY-RUN] Comando que seria executado: ${command}${c.reset}\n`)
    return true
  }

  const startTime = Date.now()
  try {
    execute(command, { cwd, stdio: 'inherit' })
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
    logger.log(`\n  ${c.green}✔${c.reset} ${c.bold}Concluído com sucesso${c.reset} em ${c.white}${elapsed}s${c.reset}\n`)
    return true
  } catch {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
    logger.log(`\n  ${c.red}✖${c.reset} ${c.bold}${label}${c.reset} falhou após ${c.white}${elapsed}s${c.reset}\n`)
    process.exitCode = 1
    return false
  }
}
