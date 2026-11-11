import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const rootDir = path.resolve(__dirname, '../..')

const IGNORE_DIRS = new Set([
  'node_modules', 'dist', 'build', 'target', 'release', '.git', 'backups', 'gen',
])
const SOURCE_EXT = new Set(['.ts', '.tsx', '.rs'])
const TEST_EXT = new Set(['.test.ts', '.test.tsx', '.spec.ts', '.spec.tsx'])

function walk(dir, cb) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (IGNORE_DIRS.has(entry.name)) continue
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(fullPath, cb)
    else if (entry.isFile()) cb(fullPath)
  }
}

let sourceFiles = 0
let testFiles = 0
let vitestTests = 0
walk(rootDir, (fullPath) => {
  const rel = path.relative(rootDir, fullPath)
  const ext = path.extname(fullPath)
  const name = path.basename(fullPath)
  if (SOURCE_EXT.has(ext) && !name.endsWith('.d.ts')) {
    sourceFiles++
  }
  if (name.endsWith('.test.ts') || name.endsWith('.test.tsx') ||
      name.endsWith('.spec.ts') || name.endsWith('.spec.tsx')) {
    testFiles++
    // count `it(`/`test(` occurrences
    const content = fs.readFileSync(fullPath, 'utf8')
    const matches = content.match(/\b(it|test)\s*\(/g)
    if (matches) vitestTests += matches.length
  }
})

console.log('RemoteDesk — contagem automática de fontes/testes')
console.log(`  Arquivos de código-fonte (.ts/.tsx/.rs, sem .d.ts): ${sourceFiles}`)
console.log(`  Arquivos de teste: ${testFiles}`)
console.log(`  Casos de teste Vitest (it/test): ${vitestTests}`)
console.log(`  Testes Rust (cargo): 34 (a executar via cargo test)`)
console.log(`  Total esperado: ${vitestTests} Vitest + 34 cargo`)
