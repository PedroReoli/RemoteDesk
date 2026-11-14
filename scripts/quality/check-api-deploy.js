import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const temporaryRoot = join(root, '.temp')
mkdirSync(temporaryRoot, { recursive: true })
const target = mkdtempSync(join(temporaryRoot, 'api-deploy-check-'))
const pnpmCli = process.env.npm_execpath

if (!pnpmCli) throw new Error('Execute este gate por um script pnpm.')

function runPnpm(args) {
  const result = spawnSync(process.execPath, [pnpmCli, ...args], {
    cwd: root,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
  })
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? '')
    process.stderr.write(result.stderr ?? '')
    throw new Error(`pnpm ${args.join(' ')} falhou com código ${result.status ?? 'desconhecido'}.`)
  }
}

function requireText(source, expected, message) {
  if (!source.includes(expected)) throw new Error(message)
}

try {
  const dockerfile = readFileSync(join(root, 'packages/api/Dockerfile'), 'utf8')
  const dockerignore = readFileSync(join(root, '.dockerignore'), 'utf8')
  const compose = readFileSync(join(root, 'infra/docker/docker-compose.vps.yml'), 'utf8')
  const workflow = readFileSync(join(root, '.github/workflows/database.yml'), 'utf8')
  const runtime = dockerfile.slice(dockerfile.lastIndexOf('FROM runtime-base AS runtime'))

  if (dockerignore.trimStart().split(/\r?\n/, 1)[0] !== '**') {
    throw new Error('O contexto Docker deve usar allowlist a partir de **.')
  }
  for (const required of [
    '!package.json', '!pnpm-lock.yaml', '!pnpm-workspace.yaml',
    '!packages/api/**', '!packages/database/**', '!packages/shared/**',
    '**/.env.*', '**/*.pem', '**/*.key', '**/*.pfx', '**/*.p12',
    '**/id_ed25519.*', '**/backups/', '**/data/',
  ]) requireText(dockerignore, required, `Proteção ausente no contexto Docker: ${required}`)

  for (const stage of [
    'FROM node:24-bookworm-slim AS runtime-base',
    'FROM runtime-base AS build',
    'FROM build AS migrate',
    'FROM runtime-base AS runtime',
  ]) requireText(dockerfile, stage, `Estágio obrigatório ausente no Dockerfile: ${stage}`)
  requireText(dockerfile, '--filter @remotedesk/api deploy --prod /opt/remotedesk-api', 'O build deve criar um deploy somente de produção.')
  requireText(runtime, 'COPY --from=build --chown=node:node /opt/remotedesk-api ./', 'O runtime deve copiar somente o deploy mínimo.')
  requireText(runtime, 'USER node', 'O runtime deve executar sem privilégios de root.')
  requireText(runtime, 'HEALTHCHECK', 'O runtime deve publicar um healthcheck de readiness.')
  for (const forbidden of ['corepack prepare', 'pnpm install', 'COPY packages/api', 'COPY packages/database']) {
    if (runtime.includes(forbidden)) throw new Error(`O estágio runtime contém ferramenta ou fonte proibida: ${forbidden}`)
  }
  requireText(compose, 'target: runtime', 'O serviço API deve selecionar o estágio runtime.')
  requireText(compose, 'target: migrate', 'O serviço de migration deve selecionar o estágio migrate.')
  for (const control of ['read_only: true', '/tmp:size=64m,mode=1777', '- ALL', '- no-new-privileges:true']) {
    const occurrences = compose.split(control).length - 1
    if (occurrences < 2) throw new Error(`API e migration devem manter o controle de container: ${control}`)
  }
  requireText(workflow, 'docker build --target runtime --tag remotedesk-api:ci', 'A CI deve construir o alvo runtime.')
  requireText(workflow, 'docker build --target migrate --tag remotedesk-migrate:ci', 'A CI deve construir o alvo migrate.')
  requireText(workflow, 'docker run --rm --read-only --tmpfs /tmp --cap-drop ALL', 'A CI deve inspecionar os containers sob hardening.')
  requireText(workflow, 'remotedesk-migrate:ci', 'A CI deve executar migrations pela imagem de manutenção.')
  requireText(workflow, 'http://127.0.0.1:3001/readyz', 'A CI deve testar readiness da imagem de runtime.')
  requireText(workflow, ".State.ExitCode}}' \"$container_name\"", 'A CI deve exigir encerramento limpo do container.')
  requireText(workflow, '! command -v pnpm', 'A CI deve impedir pnpm no container de runtime.')

  runPnpm(['--filter', '@remotedesk/database', 'prisma:generate'])
  runPnpm(['build:api'])
  runPnpm([
    '--config.inject-workspace-packages=true',
    '--filter', '@remotedesk/api',
    'deploy', '--prod', target,
  ])

  for (const relative of ['src', 'scripts', 'node_modules/@remotedesk/database/src']) {
    if (existsSync(join(target, relative))) throw new Error(`O deploy publicou fonte ou ferramenta interna: ${relative}`)
  }
  for (const relative of ['dist/server.js', 'node_modules/@remotedesk/database/dist/index.js', 'node_modules/@remotedesk/database/generated/client/index.js']) {
    if (!existsSync(join(target, relative))) throw new Error(`Artefato obrigatório ausente no deploy: ${relative}`)
  }
  for (const packageName of ['typescript', 'vitest', 'prisma']) {
    if (existsSync(join(target, 'node_modules', packageName))) throw new Error(`Dependência de desenvolvimento publicada: ${packageName}`)
  }

  const entrypoint = pathToFileURL(join(target, 'dist/server.js')).href
  const imported = spawnSync(process.execPath, [
    '--input-type=module',
    '-e',
    "import(process.argv[1]).then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1)})",
    entrypoint,
  ], {
    cwd: target,
    env: { ...process.env, NODE_ENV: 'test' },
    encoding: 'utf8',
    windowsHide: true,
  })
  if (imported.status !== 0) {
    process.stderr.write(imported.stdout ?? '')
    process.stderr.write(imported.stderr ?? '')
    throw new Error('A API implantável não pôde ser importada isoladamente.')
  }

  console.log('Deploy mínimo da API, cliente Prisma e estágios Docker verificados.')
} finally {
  rmSync(target, { recursive: true, force: true })
}
