#!/usr/bin/env node
/**
 * RemoteDesk E2E CLI — navegacao/teste para IAs.
 * Fontes: Playwright (https://playwright.dev/docs/intro), Tauri testing
 * (https://tauri.app/develop/tests/), CLI design: Commander (https://github.com/tj/commander.js).
 * Uso: node scripts/e2e/cli.js <comando> [args]
 */
import { argv } from 'node:process';

const API = process.env.REMOTEDESK_API || 'http://localhost:3000';
const FRONTEND = process.env.REMOTEDESK_FRONTEND || 'http://localhost:5173';

function log(msg){ console.log(`[e2e] ${msg}`); }
function err(msg){ console.error(`[e2e][ERR] ${msg}`); process.exitCode = 1; }

async function http(path, opts={}) {
  const t0 = performance.now();
  const res = await fetch(API + path, opts);
  const dt = performance.now() - t0;
  let body; try { body = await res.json(); } catch { body = await res.text(); }
  return { status: res.status, body, ms: dt };
}

const commands = {
  async navigate(args) {
    const target = args[0] || 'frontend';
    const url = target === 'api' ? API : (target === 'frontend' ? FRONTEND : target);
    log(`navegando para ${url}`);
    try {
      const r = await fetch(url);
      log(`HTTP ${r.status} ${r.statusText}`);
      return r.ok;
    } catch (e) { err(`falha ao navegar: ${e.message}`); return false; }
  },
  async scenario(args) {
    const name = args[0] || 'health';
    log(`cenario: ${name}`);
    if (name === 'health') {
      const r = await http('/api/v1/healthz');
      log(`healthz -> ${r.status} (${r.ms.toFixed(1)}ms) ${JSON.stringify(r.body)}`);
      return r.status < 400;
    }
    if (name === 'auth-token') {
      const r = await http('/api/v1/auth/token', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ user:'demo', pass:'demo' }) });
      log(`auth/token -> ${r.status} (${r.ms.toFixed(1)}ms)`);
      return r.status < 400;
    }
    if (name === 'devices') {
      const r = await http('/api/v1/devices');
      log(`devices -> ${r.status} (${r.ms.toFixed(1)}ms) count=${Array.isArray(r.body)?r.body.length:(r.body?.length??'n/a')}`);
      return r.status < 400;
    }
    err(`cenario desconhecido: ${name}`);
    return false;
  },
  async validate(args) {
    const key = args[0];
    log(`validando estado: ${key}`);
    if (key === 'api-up') {
      const r = await http('/api/v1/healthz');
      const ok = r.status === 200;
      log(ok ? 'OK api-up' : `FAIL api-up (${r.status})`);
      return ok;
    }
    if (key === 'frontend-up') {
      try { const r = await fetch(FRONTEND); const ok = r.ok; log(ok?'OK frontend-up':'FAIL frontend-up'); return ok; }
      catch(e){ err(e.message); return false; }
    }
    err(`estado desconhecido: ${key}`);
    return false;
  },
  async screenshot(args) {
    const out = args[0] || `.temp/screenshot-${Date.now()}.txt`;
    log(`screenshot placeholder -> ${out} (use Playwright para captura real)`);
    // Real capture requires Playwright; documentado em docs/E2E-CLI.md
    return true;
  },
  async perf(args) {
    const n = parseInt(args[0]||'5',10);
    log(`medindo performance: ${n} requests em /api/v1/healthz`);
    const times = [];
    for (let i=0;i<n;i++){ const r = await http('/api/v1/healthz'); times.push(r.ms); }
    const avg = times.reduce((a,b)=>a+b,0)/times.length;
    const max = Math.max(...times); const min = Math.min(...times);
    log(`avg=${avg.toFixed(1)}ms min=${min.toFixed(1)}ms max=${max.toFixed(1)}ms`);
    return true;
  },
  help() {
    console.log(`Comandos:
  navigate [frontend|api|url]   Navega/verifica URL
  scenario <name>              Executa cenario E2E (health, auth-token, devices)
  validate <state>             Valida estado (api-up, frontend-up)
  screenshot [out]             Screenshot (placeholder; use Playwright)
  perf [n]                     Metricas de performance (n requests)
  help                         Esta ajuda
Env: REMOTEDESK_API, REMOTEDESK_FRONTEND`);
  }
};

const [,, cmd, ...args] = argv;
const fn = commands[cmd] || commands.help;
await fn(args);
