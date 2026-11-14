import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const rootDir = path.resolve(__dirname, '../..')

const IGNORE_DIRS = new Set([
  'node_modules', 'dist', 'build', 'target', 'release', '.git', '.temp', 'backups', 'gen',
])
const SOURCE_EXT = new Set(['.ts', '.tsx', '.rs'])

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
let rustTests = 0
walk(rootDir, (fullPath) => {
  const rel = path.relative(rootDir, fullPath)
  const ext = path.extname(fullPath)
  const name = path.basename(fullPath)
  if (SOURCE_EXT.has(ext) && !name.endsWith('.d.ts')) {
    sourceFiles++
    if (ext === '.rs') {
      const content = fs.readFileSync(fullPath, 'utf8')
      rustTests += content.match(/#\s*\[\s*(?:tokio::)?test(?:\s*\([^\]]*\))?\s*\]/g)?.length ?? 0
    }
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
console.log(`  Casos de teste Rust (#[test]/#[tokio::test]): ${rustTests}`)
console.log(`  Total declarado no código: ${vitestTests} Vitest + ${rustTests} Rust`)
