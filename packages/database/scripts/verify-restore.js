import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const databasePattern = /^remotedesk_restore_[a-z0-9_]{1,48}$/
const maintenancePattern = /^[a-zA-Z0-9_-]{1,63}$/

function invoke(run, command, args, environment, capture = false) {
  return run(command, args, {
    env: environment,
    stdio: capture ? ['ignore', 'pipe', 'ignore'] : 'ignore',
    windowsHide: true,
    ...(capture ? { encoding: 'utf8' } : {}),
  })
}

function assertSucceeded(result, command, failure) {
  if (result.error?.code === 'ENOENT') throw new Error(`${command} não está no PATH.`)
  if (result.error || result.status !== 0) throw new Error(failure)
}

export function verifyRestore({ environment = process.env, run = spawnSync } = {}) {
  const dump = resolve(environment.RESTORE_DUMP_FILE || '')
  if (!environment.RESTORE_DUMP_FILE || !existsSync(dump) || !statSync(dump).isFile() || !statSync(dump).size || /\.partial$/i.test(dump)) {
    throw new Error('RESTORE_DUMP_FILE deve apontar para um dump final, existente e não vazio.')
  }

  const target = environment.RESTORE_DATABASE_NAME || ''
  if (!databasePattern.test(target)) {
    throw new Error('RESTORE_DATABASE_NAME deve começar com remotedesk_restore_ e usar somente letras minúsculas, números e underscore.')
  }
  const maintenance = environment.RESTORE_MAINTENANCE_DATABASE || 'postgres'
  if (!maintenancePattern.test(maintenance) || maintenance === target) {
    throw new Error('RESTORE_MAINTENANCE_DATABASE inválido ou igual ao banco de destino.')
  }
  for (const name of ['PGHOST', 'PGUSER', 'PGPASSWORD']) {
    if (!environment[name]) throw new Error(`${name} é obrigatório para validar a restauração.`)
  }
  const port = environment.PGPORT || '5432'
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('PGPORT inválido.')
  }

  const childEnv = { ...environment }
  delete childEnv.DATABASE_URL
  delete childEnv.PGHOSTADDR
  delete childEnv.PGSERVICE
  delete childEnv.RESTORE_DUMP_FILE
  delete childEnv.RESTORE_DATABASE_NAME
  delete childEnv.RESTORE_MAINTENANCE_DATABASE
  Object.assign(childEnv, { PGPORT: port, PGDATABASE: maintenance })

  const archive = invoke(run, 'pg_restore', ['--format=custom', '--list', dump], childEnv)
  assertSucceeded(archive, 'pg_restore', 'O arquivo não pôde ser lido como dump custom. Nenhum banco foi criado.')

  const created = invoke(run, 'createdb', ['--no-password', '--template=template0', target], childEnv)
  assertSucceeded(created, 'createdb', 'Não foi possível criar o banco isolado. Ele já pode existir; nenhum banco existente é reutilizado ou apagado.')

  const restored = invoke(run, 'pg_restore', [
    '--no-password',
    '--exit-on-error',
    '--single-transaction',
    '--no-owner',
    '--no-acl',
    `--dbname=${target}`,
    dump,
  ], childEnv)
  assertSucceeded(restored, 'pg_restore', 'A restauração falhou. O banco isolado foi mantido para inspeção e não deve ser promovido.')

  const query = `SELECT CASE
    WHEN to_regclass('public.users') IS NULL OR to_regclass('public."_prisma_migrations"') IS NULL THEN 'missing'
    ELSE (SELECT count(*)::text FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)
  END`
  const checked = invoke(run, 'psql', [
    '-XAt',
    '-v',
    'ON_ERROR_STOP=1',
    `--dbname=${target}`,
    '--command',
    query,
  ], childEnv, true)
  assertSucceeded(checked, 'psql', 'Não foi possível verificar o banco restaurado.')
  const count = String(checked.stdout || '').trim()
  const migrations = Number(count)
  if (!/^[1-9]\d*$/.test(count) || !Number.isSafeInteger(migrations)) {
    throw new Error('O banco restaurado não contém as tabelas e migrations concluídas esperadas.')
  }
  return { database: target, migrations }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    console.log(JSON.stringify(verifyRestore()))
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Falha ao validar a restauração.')
    process.exitCode = 1
  }
}
