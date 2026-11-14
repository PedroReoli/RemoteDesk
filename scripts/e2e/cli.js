#!/usr/bin/env node
/** Read-only operational diagnostics for the API and local development frontend. */
import { argv } from 'node:process'

const API = process.env.REMOTEDESK_API || 'http://localhost:3001'
const FRONTEND = process.env.REMOTEDESK_FRONTEND || 'http://localhost:1420'
const rawArguments = argv.slice(2)
const jsonMode = rawArguments.includes('--json')
const argumentsWithoutFlags = rawArguments.filter(argument => !argument.startsWith('--'))

function authHeaders() {
  const headers = {}
  if (process.env.REMOTEDESK_TOKEN) headers.authorization = `Bearer ${process.env.REMOTEDESK_TOKEN}`
  if (process.env.REMOTEDESK_API_KEY) headers['x-api-key'] = process.env.REMOTEDESK_API_KEY
  return headers
}

function output(result) {
  if (jsonMode) console.log(JSON.stringify(result))
  else if (result.ok) console.log(`[e2e] OK ${result.command}${result.note ? ` — ${result.note}` : ''}`)
  else console.error(`[e2e][ERR] ${result.command}: ${result.error}`)
  if (!result.ok) process.exitCode = 1
  return result.ok
}

function fail(command, error) {
  return output({ ok: false, command, error: String(error?.message || error) })
}

async function request(path) {
  const startedAt = performance.now()
  const response = await fetch(API + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
    headers: authHeaders(),
  })
  let body = null
  try { body = await response.json() } catch { /* A body is optional for diagnostics. */ }
  return { status: response.status, body, ms: performance.now() - startedAt }
}

async function healthCheck() {
  return request('/healthz')
}

const commands = {
  async navigate(args) {
    const target = args[0] || 'frontend'
    const url = target === 'api' ? API : target === 'frontend' ? FRONTEND : target
    const startedAt = performance.now()
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) })
      return output({
        ok: response.ok,
        command: 'navigate',
        data: { url, status: response.status },
        ms: performance.now() - startedAt,
        error: response.ok ? undefined : `HTTP ${response.status}`,
      })
    } catch (error) {
      return fail('navigate', `falha ao consultar ${url}: ${error.message}`)
    }
  },

  async scenario(args) {
    const name = args[0] || 'health'
    if (name === 'health') {
      try {
        const result = await healthCheck()
        return output({
          ok: result.status === 200,
          command: 'scenario:health',
          data: { status: result.status, body: result.body },
          ms: result.ms,
          error: result.status === 200 ? undefined : `health ${result.status}`,
        })
      } catch (error) {
        return fail('scenario:health', error)
      }
    }
    if (name === 'devices') return commands.devices()
    return fail('scenario', `cenário desconhecido: ${name} (health|devices)`)
  },

  async devices() {
    if (!process.env.REMOTEDESK_TOKEN && !process.env.REMOTEDESK_API_KEY) {
      return fail('devices', 'Configure REMOTEDESK_TOKEN ou REMOTEDESK_API_KEY.')
    }
    try {
      const result = await request('/api/v1/devices/')
      const ok = result.status === 200 && Array.isArray(result.body)
      return output({
        ok,
        command: 'devices',
        data: { status: result.status, count: ok ? result.body.length : undefined },
        ms: result.ms,
        error: ok ? undefined : 'Catálogo indisponível ou acesso negado.',
      })
    } catch (error) {
      return fail('devices', error)
    }
  },

  async run() {
    const results = []
    for (const [name, check] of [
      ['health', async () => {
        const result = await healthCheck()
        return result.status === 200
      }],
      ['readiness', async () => {
        const result = await request('/readyz')
        return result.status === 200 && result.body?.status === 'ready'
      }],
      ['devices', async () => commands.devices()],
    ]) {
      const startedAt = performance.now()
      const previousExitCode = process.exitCode
      process.exitCode = 0
      try {
        const ok = await check()
        results.push({ name, ok, ms: performance.now() - startedAt })
      } catch (error) {
        results.push({ name, ok: false, error: String(error?.message || error), ms: performance.now() - startedAt })
      }
      process.exitCode = previousExitCode
    }
    const ok = results.every(result => result.ok)
    return output({ ok, command: 'run', data: { results }, error: ok ? undefined : 'diagnóstico com falhas' })
  },

  async validate(args) {
    const key = args[0]
    if (key === 'api-up') return commands.scenario(['health'])
    if (key === 'frontend-up') return commands.navigate(['frontend'])
    return fail('validate', `estado desconhecido: ${key} (api-up|frontend-up)`)
  },

  async perf(args) {
    const count = Number.parseInt(args[0] || '5', 10)
    if (!Number.isInteger(count) || count < 1 || count > 100) return fail('perf', 'n deve estar entre 1 e 100')
    try {
      const times = []
      for (let index = 0; index < count; index += 1) times.push((await healthCheck()).ms)
      const average = times.reduce((sum, value) => sum + value, 0) / times.length
      return output({ ok: true, command: 'perf', data: {
        n: count,
        avgMs: Number(average.toFixed(1)),
        minMs: Number(Math.min(...times).toFixed(1)),
        maxMs: Number(Math.max(...times).toFixed(1)),
      } })
    } catch (error) {
      return fail('perf', error)
    }
  },

  help() {
    console.log(`Comandos:
  run                                  Diagnóstico somente leitura completo
  scenario <health|devices>            Verifica saúde ou catálogo
  devices                              Consulta o catálogo autenticado
  navigate [frontend|api|url]          Verifica alcançabilidade HTTP
  validate <api-up|frontend-up>        Valida um serviço local
  perf [1-100]                         Mede latência de /healthz
  help                                 Exibe esta ajuda
Flags: --json
Env: REMOTEDESK_API, REMOTEDESK_FRONTEND, REMOTEDESK_TOKEN, REMOTEDESK_API_KEY`)
  },
}

const [command, ...args] = argumentsWithoutFlags
if (!command) commands.help()
else if (!commands[command]) {
  fail('cli', `comando desconhecido: ${command}`)
  commands.help()
} else await commands[command](args)
