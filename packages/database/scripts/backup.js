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

  const backupRoot = join(homedir(), '.domus_backups', 'remotedesk')
  mkdirSync(backupRoot, { recursive: true, mode: 0o700 })
  const dump = join(mkdtempSync(join(backupRoot, 'backup-')), 'remotedesk.dump')
  const partial = dump + '.partial'
  const { DATABASE_URL: _databaseUrl, ...childEnv } = process.env
  const result = spawnSync('pg_dump', ['--no-password', '--format=custom', '--file', partial], {
    env: { ...childEnv, PGDATABASE: connection.href },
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
