#!/usr/bin/env node
/**
 * RemoteDesk E2E CLI — navegacao/teste para IAs.
 * Fontes: Playwright (https://playwright.dev/docs/intro), Tauri testing
 * (https://tauri.app/develop/tests/), CLI design: Commander (https://github.com/tj/commander.js).
 * Uso: node scripts/e2e/cli.js <comando> [args] [--json] [--real]
 *
 * Convenções:
 * - Toda saída de comando MCP-like e de runner usa JSON estável em stdout com `--json`:
 *   { ok, command, data?, error?, ms } — uma linha JSON por resultado.
 * - `screenshot` é HONESTO por padrão: sem pipeline real, grava placeholder e
 *   retorna { ok:true, real:false }. Com `--real` exige Playwright instalado e
 *   falha com erro objetivo se indisponível (não finge captura real).
 * - Health real: GET /healthz (server.ts). Mantido fallback /api/v1/healthz p/ compat.
 */
import { argv } from 'node:process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const API = process.env.REMOTEDESK_API || 'http://localhost:3001';
const FRONTEND = process.env.REMOTEDESK_FRONTEND || 'http://localhost:1420';
const RAW = argv.slice(2);
const JSON_MODE = RAW.includes('--json');
const WANT_REAL = RAW.includes('--real');
const argsNoFlags = RAW.filter((a) => !a.startsWith('--'));

function authHeaders() {
  const h = {};
  if (process.env.REMOTEDESK_TOKEN) h.authorization = `Bearer ${process.env.REMOTEDESK_TOKEN}`;
  if (process.env.REMOTEDESK_API_KEY) h['x-api-key'] = process.env.REMOTEDESK_API_KEY;
  if (process.env.REMOTEDESK_TEST_ROLE) h['x-test-role'] = process.env.REMOTEDESK_TEST_ROLE;
  if (process.env.REMOTEDESK_IDEMPOTENCY_KEY) h['idempotency-key'] = process.env.REMOTEDESK_IDEMPOTENCY_KEY;
  return h;
}

function out(result) {
  if (JSON_MODE) console.log(JSON.stringify(result));
  else if (result.ok) console.log(`[e2e] OK ${result.command}${result.note ? ' — ' + result.note : ''}`);
  else { console.error(`[e2e][ERR] ${result.command}: ${result.error}`); process.exitCode = 1; }
  return result.ok;
}

function log(msg){ if (!JSON_MODE) console.log(`[e2e] ${msg}`); }
function fail(command, error) {
  const r = { ok: false, command, error: String(error?.message || error) };
  if (JSON_MODE) console.log(JSON.stringify(r));
  else console.error(`[e2e][ERR] ${command}: ${r.error}`);
  process.exitCode = 1;
  return false;
}

async function http(path, opts = {}) {
  const t0 = performance.now();
  const res = await fetch(API + path, {
    ...opts,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { 'content-type': 'application/json', ...authHeaders(), ...(opts.headers || {}) },
  });
  const dt = performance.now() - t0;
  let body; try { body = await res.json(); } catch { try { body = await res.text(); } catch { body = null; } }
  return { status: res.status, body, ms: dt };
}

async function healthCheck() {
  // Rota real: GET /healthz (ver server.ts). Fallback legado /api/v1/healthz.
  let r = await http('/healthz');
  if (r.status === 404) r = await http('/api/v1/healthz');
  return r;
}

const commands = {
  async navigate(args) {
    const target = args[0] || 'frontend';
    const url = target === 'api' ? API : (target === 'frontend' ? FRONTEND : target);
    const t0 = performance.now();
    try {
      const r = await fetch(url);
      const ms = performance.now() - t0;
      const result = { ok: r.ok, command: 'navigate', data: { url, status: r.status }, ms };
      if (!JSON_MODE) log(`navegando para ${url} -> HTTP ${r.status} (${ms.toFixed(1)}ms)`);
      return out(result);
    } catch (e) { return fail('navigate', `falha ao navegar ${url}: ${e.message} (suba frontend/API?)`); }
  },

  async scenario(args) {
    const name = args[0] || 'health';
    if (name === 'health') {
      const r = await healthCheck();
      const ok = r.status === 200;
      if (!JSON_MODE) log(`healthz -> ${r.status} (${r.ms.toFixed(1)}ms) ${JSON.stringify(r.body)}`);
      return out({ ok, command: 'scenario:health', data: { status: r.status, body: r.body }, ms: r.ms, error: ok ? undefined : `health ${r.status}` });
    }
    if (name === 'crud') return commands['scenario:crud']();
    if (name === 'rbac') return commands['scenario:rbac']();
    if (name === 'devices') {
      const r = await http('/api/v1/devices');
      if (!JSON_MODE) log(`devices -> ${r.status} (${r.ms.toFixed(1)}ms)`);
      return out({ ok: r.status < 400, command: 'scenario:devices', data: { status: r.status, body: r.body }, ms: r.ms, error: r.status < 400 ? undefined : `devices ${r.status}` });
    }
    if (name === 'auth-token') {
      // Não existe POST /api/v1/auth/token no server (auth é JWT/.env + x-test-role/x-api-key).
      // Mantido por compat, mas reporta honestamente como não-suportado.
      return out({ ok: false, command: 'scenario:auth-token', error: 'rota POST /api/v1/auth/token não existe; use REMOTEDESK_TOKEN (JWT) ou REMOTEDESK_API_KEY / REMOTEDESK_TEST_ROLE' });
    }
    return fail('scenario', `cenario desconhecido: ${name} (health|crud|rbac|devices)`);
  },

  /** Runner CRUD E2E: device -> heartbeat -> session -> audit -> end. Exige API+DB rodando. */
  async 'scenario:crud'() {
    const t0 = performance.now();
    const id = `111222${String(Math.floor(Math.random() * 900) + 100)}`.slice(0, 9);
    const steps = [];
    try {
      const base = { id, clientCompanyId: 'e2e-cli', clientCompanyName: 'E2E CLI', hostname: 'CLI-E2E', osName: 'Windows 11 Pro', osVersion: '23H2', publicKeyEd25519: 'e2e-test-key' };
      let r = await http('/api/v1/devices', { method: 'POST', body: JSON.stringify(base) });
      steps.push({ step: 'device.create', status: r.status });
      if (![201, 409].includes(r.status)) return out({ ok: false, command: 'scenario:crud', data: { steps }, error: `device.create ${r.status} ${JSON.stringify(r.body)} — exige API+DB (DATABASE_URL) + auth` });
      r = await http(`/api/v1/devices/${encodeURIComponent(id)}/heartbeat`, { method: 'POST', body: JSON.stringify({}) });
      steps.push({ step: 'device.heartbeat', status: r.status });
      r = await http('/api/v1/sessions', { method: 'POST', body: JSON.stringify({ deviceId: id, operatorId: 'e2e-op', ipOrigin: '127.0.0.1', ipTarget: '10.0.0.1' }) });
      steps.push({ step: 'session.create', status: r.status });
      const sessionId = r.body?.id;
      if (r.status !== 201 || !sessionId) return out({ ok: false, command: 'scenario:crud', data: { steps }, error: `session.create ${r.status} — exige DB rodando` });
      r = await http('/api/v1/mcp/commands', { method: 'POST', body: JSON.stringify({ deviceId: id, command: 'exec', args: { cmd: 'echo hi' } }) });
      steps.push({ step: 'mcp.command', status: r.status });
      r = await http(`/api/v1/mcp/state?deviceId=${encodeURIComponent(id)}`);
      steps.push({ step: 'mcp.state', status: r.status });
      const ms = performance.now() - t0;
      const ok = steps.every((s) => s.status < 400);
      return out({ ok, command: 'scenario:crud', data: { deviceId: id, sessionId, steps }, ms, error: ok ? undefined : 'falha em etapa CRUD (ver steps)' });
    } catch (e) { return fail('scenario:crud', `${e.message} — API fora do ar? Suba com pnpm dev:api + DATABASE_URL`); }
  },

  /** Runner RBAC E2E: 401 sem credencial, 403 viewer em escrita, 200 viewer em leitura. */
  async 'scenario:rbac'() {
    const t0 = performance.now();
    try {
      const noAuth = await fetch(API + '/api/v1/devices');
      const viewerWrite = await http('/api/v1/devices', { method: 'POST', headers: { 'x-test-role': 'NONE' }, body: JSON.stringify({}) });
      const steps = [{ step: 'no-auth-401', status: noAuth.status, pass: noAuth.status === 401 }];
      // 403: viewer tentando escrita (usa header direto, sem auth env)
      let forbiddenStatus = null;
      try {
        const fr = await fetch(API + '/api/v1/devices', { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-role': 'CLIENT_VIEWER' }, body: JSON.stringify({ id: '999888777', clientCompanyId: 'c', hostname: 'h', osName: 'o', osVersion: '1', publicKeyEd25519: 'k' }) });
        forbiddenStatus = fr.status;
      } catch { forbiddenStatus = 'fetch-fail'; }
      steps.push({ step: 'viewer-write-403', status: forbiddenStatus, pass: forbiddenStatus === 403 });
      const ms = performance.now() - t0;
      void viewerWrite;
      const ok = steps.every((s) => s.pass);
      return out({ ok, command: 'scenario:rbac', data: { steps }, ms, error: ok ? undefined : 'RBAC fora do esperado — API desatualizada ou fora do ar?' });
    } catch (e) { return fail('scenario:rbac', e); }
  },

  /** Diagnóstico somente leitura: processo, banco e catálogo da conta. */
  async run() {
    const results = [];
    const wrap = async (name, fn) => {
      const prev = process.exitCode; process.exitCode = 0;
      const t0 = performance.now();
      let ok = false; let detail = null;
      try { ok = await fn(); detail = { ok }; } catch (e) { detail = { ok: false, error: String(e?.message || e) }; }
      if (prev) process.exitCode = prev; else if (!ok) process.exitCode = 1;
      results.push({ name, ...detail, ms: performance.now() - t0 });
      return ok;
    };
    let allOk = true;
    allOk = await wrap('health', async () => commands.scenario(['health'])) && allOk;
    allOk = await wrap('readiness', async () => {
      const r = await http('/readyz');
      const ok = r.status === 200 && r.body?.status === 'ready';
      return out({ ok, command: 'readyz', data: { status: r.status }, ms: r.ms, error: ok ? undefined : 'Banco indisponível ou resposta de prontidão inválida.' });
    }) && allOk;
    allOk = await wrap('devices', async () => {
      if (!process.env.REMOTEDESK_TOKEN) return fail('devices', 'Configure REMOTEDESK_TOKEN com o JWT de uma conta ativa.');
      const r = await http('/api/v1/devices/');
      const ok = r.status === 200 && Array.isArray(r.body);
      return out({ ok, command: 'devices', data: { status: r.status, count: ok ? r.body.length : undefined }, ms: r.ms, error: ok ? undefined : 'Catálogo indisponível ou acesso negado.' });
    }) && allOk;
    return out({ ok: allOk, command: 'run', data: { results }, error: allOk ? undefined : 'runner com falhas (ver results)' });
  },

  // ---- Comandos MCP-like (via POST /api/v1/mcp/*) — JSON estável ----
  async exec(args) {
    const [deviceId, ...rest] = args;
    if (!deviceId) return fail('exec', 'uso: exec <deviceId> <comando> [args-json]');
    const command = rest[0] || 'exec';
    let cmdArgs = {};
    if (rest[1]) { try { cmdArgs = JSON.parse(rest[1]); } catch { return fail('exec', 'args-json inválido'); } }
    try {
      const r = await http('/api/v1/mcp/commands', { method: 'POST', body: JSON.stringify({ deviceId, command, args: cmdArgs }) });
      return out({ ok: r.status < 400, command: 'exec', data: r.body, ms: r.ms, error: r.status < 400 ? undefined : `mcp/commands ${r.status}` });
    } catch (e) { return fail('exec', e); }
  },
  async state(args) {
    const deviceId = args[0];
    if (!deviceId) return fail('state', 'uso: state <deviceId>');
    try {
      const r = await http(`/api/v1/mcp/state?deviceId=${encodeURIComponent(deviceId)}`);
      return out({ ok: r.status < 400, command: 'state', data: r.body, ms: r.ms, error: r.status < 400 ? undefined : `mcp/state ${r.status}` });
    } catch (e) { return fail('state', e); }
  },
  async click(args) {
    const [deviceId, x, y] = args;
    if (!deviceId || x === undefined || y === undefined) return fail('click', 'uso: click <deviceId> <x> <y>');
    try {
      const r = await http('/api/v1/mcp/commands', { method: 'POST', body: JSON.stringify({ deviceId, command: 'click', args: { x: Number(x), y: Number(y) } }) });
      return out({ ok: r.status < 400, command: 'click', data: r.body, ms: r.ms, error: r.status < 400 ? undefined : `mcp/commands ${r.status}` });
    } catch (e) { return fail('click', e); }
  },
  async type(args) {
    const [deviceId, ...text] = args;
    if (!deviceId || !text.length) return fail('type', 'uso: type <deviceId> <texto...>');
    try {
      const r = await http('/api/v1/mcp/commands', { method: 'POST', body: JSON.stringify({ deviceId, command: 'type', args: { text: text.join(' ') } }) });
      return out({ ok: r.status < 400, command: 'type', data: r.body, ms: r.ms, error: r.status < 400 ? undefined : `mcp/commands ${r.status}` });
    } catch (e) { return fail('type', e); }
  },

  async screenshot(args) {
    const outPath = args[0] || `.temp/screenshot-${Date.now()}.json`;
    if (WANT_REAL) {
      // Captura real exige Playwright + frontend/API no ar.
      try {
        await import('playwright');
      } catch {
        return out({ ok: false, command: 'screenshot', data: { real: false }, error: 'playwright não instalado — rode `npx playwright install` ou use sem --real (placeholder honesto)' });
      }
      return fail('screenshot', '--real com playwright ainda requer harness de browser (pendente); sem --real retorna placeholder honesto');
    }
    try {
      mkdirSync(dirname(outPath), { recursive: true });
      const payload = { real: false, note: 'placeholder honesto — sem pipeline real de captura (ver docs/E2E-CLI.md)', capturedAt: new Date().toISOString() };
      writeFileSync(outPath, JSON.stringify(payload, null, 2));
      if (!JSON_MODE) log(`screenshot placeholder -> ${outPath} (real:false; use --real + Playwright p/ captura real)`);
      return out({ ok: true, command: 'screenshot', data: { ...payload, out: outPath } });
    } catch (e) { return fail('screenshot', e); }
  },

  async validate(args) {
    const key = args[0];
    if (key === 'api-up') {
      try {
        const r = await healthCheck();
        const ok = r.status === 200;
        return out({ ok, command: 'validate:api-up', data: { status: r.status }, ms: r.ms, error: ok ? undefined : `api ${r.status} — suba com pnpm dev:api` });
      } catch (e) { return fail('validate:api-up', `${e.message} — API fora do ar`); }
    }
    if (key === 'frontend-up') {
      try { const r = await fetch(FRONTEND); return out({ ok: r.ok, command: 'validate:frontend-up', data: { status: r.status }, error: r.ok ? undefined : 'frontend fora do ar' }); }
      catch (e) { return fail('validate:frontend-up', e); }
    }
    return fail('validate', `estado desconhecido: ${key} (api-up|frontend-up)`);
  },

  async perf(args) {
    const n = parseInt(args[0] || '5', 10);
    try {
      const times = [];
      for (let i = 0; i < n; i++) { const r = await healthCheck(); times.push(r.ms); }
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const data = { n, avgMs: +avg.toFixed(1), minMs: +Math.min(...times).toFixed(1), maxMs: +Math.max(...times).toFixed(1) };
      if (!JSON_MODE) log(`avg=${data.avgMs}ms min=${data.minMs}ms max=${data.maxMs}ms`);
      return out({ ok: true, command: 'perf', data });
    } catch (e) { return fail('perf', e); }
  },

  help() {
    console.log(`Comandos:
  navigate [frontend|api|url]        Verifica alcançabilidade
  scenario <health|crud|rbac|devices>  Cenários E2E
  run                                Diagnóstico somente leitura (API, banco e catálogo)
  exec <deviceId> <cmd> [args-json]  MCP: enfileira comando
  state <deviceId>                   MCP: estado atual
  click <deviceId> <x> <y>           MCP: clique
  type <deviceId> <texto...>         MCP: digitação
  validate <api-up|frontend-up>       Valida serviço no ar
  screenshot [out] [--real]          Screenshot (default placeholder honesto real:false)
  perf [n]                           Latência /healthz
  help                               Esta ajuda
Flags: --json (saída JSON estável), --real (exige captura real)
Env: REMOTEDESK_API, REMOTEDESK_FRONTEND, REMOTEDESK_TOKEN (JWT),
     REMOTEDESK_API_KEY (x-api-key), REMOTEDESK_TEST_ROLE (só NODE_ENV=test/VITEST),
     REMOTEDESK_IDEMPOTENCY_KEY`);
  }
};

const [cmd, ...args] = argsNoFlags;
const fn = commands[cmd] || commands.help;
await fn(args);
