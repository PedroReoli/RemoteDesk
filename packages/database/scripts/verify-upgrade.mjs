import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const database = 'remotedesk_upgrade_validation'
const firstUpgrade = '20261117000000_support_codes'
const prismaDirectory = fileURLToPath(new URL('../prisma/', import.meta.url))
const schema = join(prismaDirectory, 'schema.prisma')
const migrations = join(prismaDirectory, 'migrations')
const require = createRequire(import.meta.url)

function isolatedUrl(value) {
  const message = `REMOTEDESK_UPGRADE_DATABASE_URL deve apontar para um banco novo ${database} em 127.0.0.1.`
  try {
    const url = new URL(value)
    const params = [...url.searchParams.entries()]
    if (url.protocol === 'postgresql:' && url.hostname === '127.0.0.1' && url.port
        && url.pathname === '/' + database && url.username && url.password && !url.hash
        && (params.length === 0 || (params.length === 1 && params[0][0] === 'schema' && params[0][1] === 'public'))) {
      return url
    }
  } catch { /* Do not report the raw URL. */ }
  throw new Error(message)
}

function run(command, args, environment, description) {
  const result = spawnSync(command, args, { env: environment, input: '', encoding: 'utf8', windowsHide: true })
  if (result.error?.code === 'ENOENT') throw new Error(`${command} não está no PATH.`)
  if (result.error || result.status !== 0) throw new Error(description)
  return result.stdout.trim()
}

function verifyUpgrade(url) {
  const prismaEnv = { ...process.env, DATABASE_URL: url.href }
  const pgEnv = {
    ...process.env,
    PGHOST: url.hostname, PGPORT: url.port, PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: 'postgres',
  }
  delete pgEnv.PGHOSTADDR
  delete pgEnv.PGSERVICE
  delete pgEnv.PGOPTIONS
  delete pgEnv.DATABASE_URL
  delete pgEnv.REMOTEDESK_UPGRADE_DATABASE_URL

  const prisma = (...args) => run(process.execPath, [require.resolve('prisma'), ...args], prismaEnv, 'O comando Prisma do ensaio falhou.')
  const sql = (query, transactional = false) => run('psql', [
    '-XAt', '--no-password', '-v', 'ON_ERROR_STOP=1', '--dbname', database,
    ...(transactional ? ['--single-transaction'] : []), '--command', query,
  ], pgEnv, 'A verificação SQL do ensaio falhou.')
  const manifest = () => sql(manifestSql).split(/\r?\n/)
  const dirs = readdirSync(migrations, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  const baselineCount = dirs.indexOf(firstUpgrade)
  if (baselineCount < 1) throw new Error('A fronteira versionada de upgrade não foi encontrada.')

  run('createdb', ['--no-password', '--template=template0', database], pgEnv, 'Não foi possível criar o banco isolado. Nenhum banco existente será reutilizado.')
  const scratch = mkdtempSync(join(tmpdir(), 'remotedesk-upgrade-schema-'))
  try {
    const stagedMigrations = join(scratch, 'migrations')
    mkdirSync(stagedMigrations)
    copyFileSync(schema, join(scratch, 'schema.prisma'))
    copyFileSync(join(migrations, 'migration_lock.toml'), join(stagedMigrations, 'migration_lock.toml'))
    for (const name of dirs.slice(0, baselineCount)) {
      cpSync(join(migrations, name), join(stagedMigrations, name), { recursive: true })
    }
    prisma('migrate', 'deploy', '--schema', join(scratch, 'schema.prisma'))
    sql(fixtureSql, true)
    const before = sql(snapshotSql)
    const previous = manifest()
    if (previous.length !== baselineCount || !before || sql("SELECT to_regclass('public.support_codes') IS NULL") !== 't') {
      throw new Error('A baseline anterior aos códigos de suporte não foi comprovada.')
    }

    prisma('migrate', 'deploy', '--schema', schema)
    const upgraded = manifest()
    if (sql(snapshotSql) !== before || previous.some((line, index) => upgraded[index] !== line)
        || upgraded.length !== dirs.length || upgraded.some((line, index) => line.split('|')[0] !== dirs[index])) {
      throw new Error('O upgrade alterou os dados de referência ou o histórico de migrations.')
    }
    if (sql(afterSql) !== 't') throw new Error('O upgrade não preservou os vínculos e não criou as estruturas esperadas.')
    prisma('migrate', 'diff', '--from-schema-datasource', schema, '--to-schema-datamodel', schema, '--exit-code')
    prisma('migrate', 'deploy', '--schema', schema)
    if (manifest().join('\n') !== upgraded.join('\n') || sql(snapshotSql) !== before) {
      throw new Error('Reexecutar migrations alterou o banco de validação.')
    }
    return { database, baselineMigrations: baselineCount, upgradedMigrations: upgraded.length, fixturePreserved: true, schemaDrift: false }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

const fixtureSql = `
INSERT INTO public.users (id, email, name, "passwordHash", role, "updatedAt")
VALUES ('upgrade-user', 'upgrade@example.invalid', 'Upgrade fixture', 'unusable-fixture', 'OPERATOR', CURRENT_TIMESTAMP);
INSERT INTO public.client_companies (id, cnpj, "corporateName", "tradeName", "updatedAt")
VALUES ('upgrade-company', 'upgrade-fixture', 'Upgrade fixture', 'Upgrade fixture', CURRENT_TIMESTAMP);
INSERT INTO public.devices (id, "clientCompanyId", hostname, "osName", "osVersion", "publicKeyEd25519", "updatedAt")
VALUES ('upgrade-device', 'upgrade-company', 'upgrade-host', 'Windows', 'fixture', 'unusable-fixture', CURRENT_TIMESTAMP);
INSERT INTO public.session_requests (id, "deviceId", "operatorId", scope, "expiresAt")
VALUES ('upgrade-request', 'upgrade-device', 'upgrade-user', 'VIEW', CURRENT_TIMESTAMP + interval '2 minutes');
INSERT INTO public.ai_actions (id, actor, action, target, payload)
VALUES ('upgrade-audit', 'upgrade-user', 'session_request:create', 'upgrade-device', '{"requestId":"upgrade-request"}');
`
const snapshotSql = `
SELECT jsonb_build_object(
  'user', to_jsonb(u), 'company', to_jsonb(c), 'device', to_jsonb(d) - 'selfManaged',
  'request', to_jsonb(r) - 'supportCodeId', 'audit', to_jsonb(a)
) FROM public.users u
JOIN public.session_requests r ON r."operatorId" = u.id
JOIN public.devices d ON d.id = r."deviceId"
JOIN public.client_companies c ON c.id = d."clientCompanyId"
JOIN public.ai_actions a ON a.target = d.id
WHERE u.id = 'upgrade-user' AND r.id = 'upgrade-request' AND a.id = 'upgrade-audit'
`
const manifestSql = `
SELECT migration_name, checksum FROM public."_prisma_migrations"
WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
`
const afterSql = `
SELECT to_regclass('public.support_codes') IS NOT NULL
  AND to_regclass('public."ai_actions_target_createdAt_idx"') IS NOT NULL
  AND to_regclass('public."ai_actions_target_action_createdAt_idx"') IS NOT NULL
  AND EXISTS (SELECT FROM public.devices WHERE id = 'upgrade-device' AND "selfManaged" = false)
  AND EXISTS (SELECT FROM public.session_requests WHERE id = 'upgrade-request' AND "supportCodeId" IS NULL)
`

try {
  console.log(JSON.stringify(verifyUpgrade(isolatedUrl(process.env.REMOTEDESK_UPGRADE_DATABASE_URL))))
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Falha no ensaio de upgrade.')
  process.exitCode = 1
}
