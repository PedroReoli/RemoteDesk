import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { c } from '../cli/colors.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const rootDir = path.resolve(__dirname, '../..')
const MAX_LINES = 750
const WARN_LINES = 600

const IGNORE_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'target',
  'release',
  '.git',
  '.temp',
  'backups',
  'generated',
])

const VALID_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.css', '.rs'])

let filesChecked = 0
let failedFiles = []
let warningFiles = []

function checkDir(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (IGNORE_DIRS.has(entry.name)) continue
    const fullPath = path.join(dir, entry.name)

    if (entry.isDirectory()) {
      checkDir(fullPath)
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name)
      if (VALID_EXTENSIONS.has(ext)) {
        filesChecked++
        const content = fs.readFileSync(fullPath, 'utf8')
        const lines = content.split('\n').length
        const relative = path.relative(rootDir, fullPath)

        if (lines > MAX_LINES) {
          failedFiles.push({ path: relative, lines })
        } else if (lines > WARN_LINES) {
          warningFiles.push({ path: relative, lines })
        }
      }
    }
  }
}

console.log(`\n  ${c.cyan}▸${c.reset} Verificando teto de linhas por arquivo (Limite: ${MAX_LINES})...`)
checkDir(rootDir)

console.log(`  ${c.dim}Arquivos analisados: ${filesChecked}${c.reset}`)

if (warningFiles.length > 0) {
  console.log(`\n  ${c.yellow}⚠ Atenção: Arquivos se aproximando do limite (> ${WARN_LINES} linhas):${c.reset}`)
  for (const w of warningFiles) {
    console.log(`    - ${w.path} (${w.lines} linhas)`)
  }
}

if (failedFiles.length > 0) {
  console.log(`\n  ${c.red}✖ FALHA: Arquivos violaram o teto máximo de ${MAX_LINES} linhas:${c.reset}`)
  for (const f of failedFiles) {
    console.log(`    - ${f.path} (${f.lines} linhas)`)
  }
  process.exit(1)
} else {
  console.log(`  ${c.green}✔ Todos os arquivos respeitam a regra de governança (${MAX_LINES} linhas).${c.reset}\n`)
  process.exit(0)
}
