import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, renameSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

function backup() {
  const rawUrl = process.env.DATABASE_URL
  if (!rawUrl) throw new Error('Configure DATABASE_URL antes de executar o backup.')

  let connection
  try {
    connection = new URL(rawUrl)
  } catch {
    throw new Error('DATABASE_URL inválida.')
  }
  if (!['postgres:', 'postgresql:'].includes(connection.protocol) ||
      !connection.hostname || connection.pathname.length <= 1 || connection.hash) {
    throw new Error('Informe uma URL PostgreSQL com host e banco explícitos.')
  }
  // schema is a Prisma option, not a libpq connection parameter.
  connection.searchParams.delete('schema')
  const optionVariables = new Map([
    ['sslmode', 'PGSSLMODE'],
    ['sslrootcert', 'PGSSLROOTCERT'],
    ['sslcert', 'PGSSLCERT'],
    ['sslkey', 'PGSSLKEY'],
    ['connect_timeout', 'PGCONNECT_TIMEOUT'],
  ])
  const options = {}
  for (const [name, value] of connection.searchParams) {
    const variable = optionVariables.get(name)
    if (!variable) throw new Error('DATABASE_URL contém opção não suportada pelo backup.')
    options[variable] = value
  }
  const host = connection.hostname.replace(/^\[|\]$/g, '')
  const database = decodeURIComponent(connection.pathname.slice(1))
  if (database.includes('=') || database.includes('/') || host.includes(',')) {
    throw new Error('Informe um único host e nome de banco na URL PostgreSQL.')
  }

  const backupRoot = join(homedir(), '.domus_backups', 'remotedesk')
  mkdirSync(backupRoot, { recursive: true, mode: 0o700 })
  const dump = join(mkdtempSync(join(backupRoot, 'backup-')), 'remotedesk.dump')
  const partial = dump + '.partial'
  const childEnv = { ...process.env }
  delete childEnv.DATABASE_URL
  delete childEnv.PGHOSTADDR
  delete childEnv.PGSERVICE
  const result = spawnSync('pg_dump', ['--no-password', '--format=custom', '--file', partial], {
    env: {
      ...childEnv,
      PGHOST: host,
      PGPORT: connection.port || '5432',
      PGDATABASE: database,
      PGUSER: decodeURIComponent(connection.username),
      PGPASSWORD: decodeURIComponent(connection.password),
      ...options,
    },
    stdio: 'ignore',
    windowsHide: true,
  })
  if (result.error?.code === 'ENOENT') throw new Error('pg_dump não está no PATH.')
  if (result.error || result.status !== 0 || !statSync(partial).size) {
    throw new Error('pg_dump falhou. Confira as permissões e a conexão. Arquivos .partial não são backups válidos.')
  }
  if (process.platform !== 'win32') chmodSync(partial, 0o600)
  renameSync(partial, dump)
  console.log(dump)
}

try {
  backup()
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Falha no backup.')
  process.exitCode = 1
}
