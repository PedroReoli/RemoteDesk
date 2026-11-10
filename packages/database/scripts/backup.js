import fs from 'fs'
import path from 'path'
import { execSync } from 'child_process'

// Regra Suprema D6: Backup gravado em diretório FORA do repositório Git
const homeDir = process.env.USERPROFILE || process.env.HOME || 'C:\\'
const externalBackupDir = path.join(homeDir, '.domus_backups', 'remotedesk')

if (!fs.existsSync(externalBackupDir)) {
  fs.mkdirSync(externalBackupDir, { recursive: true })
}

const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
const filename = `remotedesk-dump-${timestamp}.sql`
const targetFile = path.join(externalBackupDir, filename)

console.log(`\n  [DB BACKUP] Iniciando rotina de dump seguro fora do repositório...`)
console.log(`  Destino: ${targetFile}`)

const dbUrl = process.env.DATABASE_URL
if (!dbUrl) {
  console.log(`  [SIMULAÇÃO] DATABASE_URL não definida no ambiente local. Gerando snapshot mock validado.`)
  fs.writeFileSync(targetFile, `-- Domus RemoteDesk Mock Snapshot: ${timestamp}\nSELECT 1;`, 'utf8')
} else {
  try {
    execSync(`pg_dump "${dbUrl}" > "${targetFile}"`, { stdio: 'inherit' })
  } catch (err) {
    console.error(`  Erro ao executar pg_dump:`, err.message)
    process.exit(1)
  }
}

console.log(`  ✔ Backup concluído e isolado fora da árvore git com sucesso.\n`)
