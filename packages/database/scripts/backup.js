import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export function backup({ environment = process.env, homeDirectory = homedir(), run = spawnSync } = {}) {
  const rawUrl = environment.DATABASE_URL
  if (!rawUrl) throw new Error('Configure DATABASE_URL antes de executar o backup.')

  let connection
  try {
    connection = new URL(rawUrl)
  } catch {
    throw new Error('DATABASE_URL inválida.')
  }
  if (!['postgres:', 'postgresql:'].includes(connection.protocol) || !connection.hostname ||
      !connection.username || !connection.password || connection.pathname.length <= 1 || connection.hash) {
    throw new Error('Informe uma URL PostgreSQL com host, banco, usuário e senha explícitos.')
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

  const backupRoot = join(homeDirectory, '.domus_backups', 'remotedesk')
  mkdirSync(backupRoot, { recursive: true, mode: 0o700 })
  const backupDirectory = mkdtempSync(join(backupRoot, 'backup-'))
  const dump = join(backupDirectory, 'remotedesk.dump')
  const partial = dump + '.partial'
  const childEnv = { ...environment }
  delete childEnv.DATABASE_URL
  delete childEnv.PGHOSTADDR
  delete childEnv.PGSERVICE
  const result = run('pg_dump', ['--no-password', '--format=custom', '--file', partial], {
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
  const partialExists = existsSync(partial)
  const discardEmptyDirectory = () => { if (!partialExists) rmdirSync(backupDirectory) }
  if (result.error?.code === 'ENOENT') { discardEmptyDirectory(); throw new Error('pg_dump não está no PATH.') }
  if (result.error || result.status !== 0 || !partialExists || !statSync(partial).size) {
    discardEmptyDirectory()
    throw new Error('pg_dump falhou. Confira as permissões e a conexão. Arquivos .partial não são backups válidos.')
  }
  if (process.platform !== 'win32') chmodSync(partial, 0o600)
  renameSync(partial, dump)
  return dump
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    console.log(backup())
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Falha no backup.')
    process.exitCode = 1
  }
}
