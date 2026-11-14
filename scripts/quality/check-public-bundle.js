import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const output = join(root, 'apps', 'desktop', 'dist')
if (!existsSync(output)) {
  throw new Error('O bundle público não existe. Execute pnpm build:desktop primeiro.')
}

function bundleFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? bundleFiles(path) : [path]
  })
}

const readable = bundleFiles(output).filter(file => ['.css', '.html', '.js'].includes(extname(file)))
if (!readable.some(file => extname(file) === '.js')) {
  throw new Error('O bundle público não contém JavaScript compilado.')
}

const markers = [
  'Inspecione componentes reais',
  'Esta galeria existe somente em desenvolvimento.',
  'design-system-title',
  'ds-input',
]
for (const file of readable) {
  const content = readFileSync(file, 'utf8')
  const leaked = markers.find(marker => content.includes(marker))
  if (leaked) throw new Error(`A galeria de desenvolvimento vazou para o bundle público: ${leaked}`)
}

console.log(`Bundle público verificado em ${readable.length} arquivos; galeria de desenvolvimento ausente.`)
