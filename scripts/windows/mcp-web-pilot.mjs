// Temporary HTTPS/OAuth pilot for the diagnostic endpoint. All grants are held in memory.
import { spawn } from 'node:child_process'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { createServer, request as forward } from 'node:http'
import { get as httpsGet } from 'node:https'
import { Resolver } from 'node:dns'
import { once } from 'node:events'
import { dirname, isAbsolute, join } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const [transportOrCloudflared, desktop] = process.argv.slice(2)
const sshTarget = process.env.REMOTEDESK_PILOT_SSH_TARGET
const sshKey = process.env.REMOTEDESK_PILOT_SSH_KEY
const useSsh = transportOrCloudflared === '--ssh'
if (!desktop || !isAbsolute(desktop) || (!useSsh && (!transportOrCloudflared || !isAbsolute(transportOrCloudflared)))) {
  throw new Error('Informe os caminhos absolutos do cloudflared (ou --ssh) e do RemoteDesk instalado.')
}
const namedHost = process.env.REMOTEDESK_PILOT_PUBLIC_HOST
const tunnelToken = process.env.REMOTEDESK_PILOT_TUNNEL_TOKEN
if (useSsh) {
  if (!namedHost || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(namedHost) ||
      !sshTarget || !sshKey || !isAbsolute(sshKey)) {
    throw new Error('Configure REMOTEDESK_PILOT_PUBLIC_HOST, REMOTEDESK_PILOT_SSH_TARGET e REMOTEDESK_PILOT_SSH_KEY (caminho absoluto).')
  }
} else if ((namedHost || tunnelToken) &&
    (!namedHost || !tunnelToken || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(namedHost))) {
  throw new Error('Configure o hostname público e o token do túnel nomeado juntos.')
}
const assets = {
  '/appearance.css': ['text/css; charset=utf-8', readFileSync(new URL('./mcp-web-pilot.css', import.meta.url))],
  '/remotedesk.png': ['image/png', readFileSync(new URL('../../apps/desktop/src-tauri/icons/128x128.png', import.meta.url))],
}
const quickDns = new Resolver({ timeout: 2200, tries: 1 })
quickDns.setServers(['1.1.1.1', '1.0.0.1'])
const scope = 'remotedesk:diagnostics'
const owner = 'local-pilot-owner'
const random = () => randomBytes(32).toString('base64url')
const digest = value => createHash('sha256').update(value).digest()
const equal = (first, second) => timingSafeEqual(digest(first), digest(second))
const password = random()
const introspectionSecret = random()
const instance = random()
const deadline = Date.now() + 30 * 60_000
const clients = new Map()
const interactions = new Map()
const codes = new Map()
const tokens = new Map()
const clientsFile = process.env.REMOTEDESK_PILOT_CLIENTS_FILE ||
  join(process.env.LOCALAPPDATA || process.cwd(), 'Domus RemoteDesk', 'mcp-oauth-clients.json')
let attempts = 0
let issuer

function loadClients() {
  if (!issuer) return
  try {
    const saved = JSON.parse(readFileSync(clientsFile, 'utf8'))
    const entries = saved?.[issuer]
    if (!Array.isArray(entries)) return
    for (const item of entries) {
      if (typeof item?.client_id === 'string' && Array.isArray(item?.redirect_uris) && item.redirect_uris.every(callback)) {
        clients.set(item.client_id, item.redirect_uris)
      }
    }
  } catch { /* ignore missing or invalid cache */ }
}

function saveClients() {
  if (!issuer) return
  let store = {}
  try { store = JSON.parse(readFileSync(clientsFile, 'utf8')) } catch { store = {} }
  if (!store || typeof store !== 'object' || Array.isArray(store)) store = {}
  store[issuer] = [...clients.entries()].map(([client_id, redirect_uris]) => ({ client_id, redirect_uris }))
  mkdirSync(dirname(clientsFile), { recursive: true })
  writeFileSync(clientsFile, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 })
}

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

function page(res, html, status = 200) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
    'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff',
  })
  res.end(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Domus RemoteDesk</title><link rel="stylesheet" href="/appearance.css"></head><body><main><header><img src="/remotedesk.png" width="36" height="36" alt="">Domus RemoteDesk</header>${html}</main></body></html>`)
}

function asset(res, path) {
  if (!Object.hasOwn(assets, path)) return false
  const [type, content] = assets[path]
  res.writeHead(200, { 'content-type': type, 'x-content-type-options': 'nosniff' })
  res.end(content)
  return true
}

function consent(res, id, invalid = false) {
  return page(res, `<h1>Conectar ao ChatGPT</h1>
    <p>Permita que o ChatGPT consulte a versão do RemoteDesk e o estado do serviço durante esta sessão.</p>
    <form action="/approve" method="post">
      <input type="hidden" name="interaction" value="${id}">
      ${invalid ? '<p class="error" role="alert">Código incorreto. Copie novamente pelo RemoteDesk.</p>' : ''}
      <label for="approval">Código de autorização</label>
      <input id="approval" type="password" name="password" required autocomplete="off" spellcheck="false" maxlength="43" aria-describedby="code-help">
      <p id="code-help">No RemoteDesk, abra <strong>Pareamento MCP → No meu PC</strong> e clique em <strong>Copiar código OAuth</strong>.</p>
      <button type="submit">Autorizar diagnóstico</button>
    </form>`, invalid ? 400 : 200)
}

function callback(value) {
  return typeof value === 'string' &&
    /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]{1,180})$/.test(value)
}

async function body(req, type) {
  if (req.headers['content-type']?.split(';')[0] !== type) throw new Error('content type')
  const chunks = []
  let size = 0
  for await (const buffer of req) {
    size += buffer.length
    if (size > 8192) throw new Error('body too large')
    chunks.push(buffer)
  }
  const payload = Buffer.concat(chunks).toString('utf8')
  if (type === 'application/json') return JSON.parse(payload)
  const fields = new URLSearchParams(payload)
  if (new Set(fields.keys()).size !== [...fields].length) throw new Error('duplicate parameters')
  return Object.fromEntries(fields)
}

function transient(map, key, value, ttl) {
  for (const [id, entry] of map) if (entry.expires <= Date.now()) map.delete(id)
  if (map.size >= 64) return false
  map.set(key, { ...value, expires: Math.min(deadline, Date.now() + ttl) })
  return true
}

function consume(map, key) {
  const entry = map.get(key)
  map.delete(key)
  return entry?.expires > Date.now() ? entry : null
}

const resource = () => `${issuer}/mcp`

function proxy(req, res, path) {
  const headers = { host: '127.0.0.1:40124' }
  for (const name of ['authorization', 'accept', 'content-type', 'mcp-protocol-version', 'origin']) {
    if (req.headers[name]) headers[name] = req.headers[name]
  }
  const upstream = forward({ hostname: '127.0.0.1', port: 40124, path, method: req.method, headers }, response => {
    res.writeHead(response.statusCode, response.headers)
    response.pipe(res)
  })
  upstream.setTimeout(7000, () => upstream.destroy())
  upstream.on('error', () => {
    if (!res.headersSent) json(res, 503, { error: 'remotedesk_unavailable' })
    else res.destroy()
  })
  req.pipe(upstream)
}

async function route(req, res) {
  if (!issuer || Date.now() >= deadline) return json(res, 503, { error: 'session_unavailable' })
  const url = new URL(req.url, issuer)
  const path = url.pathname
  if (req.method === 'GET' && asset(res, path)) return
  if (['/mcp', '/.well-known/oauth-protected-resource/mcp'].includes(path)) {
    if (url.search || !['GET', 'POST'].includes(req.method)) return json(res, 404, { error: 'not_found' })
    return proxy(req, res, path)
  }
  if (req.method === 'GET' && path === '/.well-known/oauth-authorization-server') {
    return json(res, 200, {
      issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
      registration_endpoint: `${issuer}/register`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      authorization_response_iss_parameter_supported: true, scopes_supported: [scope],
      remotedesk_pilot_instance: instance,
    })
  }
  if (req.method === 'POST' && path === '/register') {
    const client = await body(req, 'application/json')
    const redirects = client.redirect_uris
    if (!Array.isArray(redirects) || redirects.length < 1 || redirects.length > 4 || !redirects.every(callback)) {
      return json(res, 400, { error: 'invalid_redirect_uri' })
    }
    if (clients.size >= 32) return json(res, 429, { error: 'temporarily_unavailable' })
    const id = random()
    clients.set(id, redirects)
    saveClients()
    return json(res, 201, {
      client_id: id, redirect_uris: redirects, response_types: ['code'],
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], scope,
    })
  }
  if (req.method === 'GET' && path === '/authorize') {
    const p = url.searchParams
    const client = p.get('client_id')
    const redirect = p.get('redirect_uri')
    const challenge = p.get('code_challenge')
    const state = p.get('state')
    const scopes = (p.get('scope') ?? scope).split(' ')
    if (new Set(p.keys()).size !== [...p].length || !clients.get(client)?.includes(redirect) ||
        p.get('response_type') !== 'code' || p.get('code_challenge_method') !== 'S256' ||
        !/^[\w-]{43}$/.test(challenge ?? '') || !state || state.length > 1024 ||
        (p.has('resource') && p.get('resource') !== resource()) ||
        scopes.some(item => item !== scope)) {
      return page(res, '<h1>Solicitação inválida ou expirada</h1><p>Volte aos Plugins do ChatGPT e tente conectar novamente com a URL HTTPS exibida no RemoteDesk.</p>', 400)
    }
    const id = random()
    if (!transient(interactions, id, { client, redirect, challenge, state }, 180_000)) {
      return json(res, 429, { error: 'temporarily_unavailable' })
    }
    return consent(res, id)
  }
  if (req.method === 'POST' && path === '/approve') {
    if (req.headers.origin !== issuer) return json(res, 403, { error: 'access_denied' })
    if (attempts >= 25) {
      return page(res, '<h1>Limite de tentativas atingido</h1><p>O código desta sessão foi bloqueado após muitas tentativas incorretas. Encerre e reinicie o servidor MCP no RemoteDesk para gerar um novo código e tente novamente no ChatGPT.</p>', 403)
    }
    const data = await body(req, 'application/x-www-form-urlencoded')
    if (!(interactions.get(data.interaction)?.expires > Date.now())) {
      return page(res, '<h1>O pedido expirou</h1><p>Volte aos Plugins do ChatGPT e abra uma nova autorização.</p>', 400)
    }
    if (!equal(data.password || '', password)) {
      attempts++
      return consent(res, data.interaction, true)
    }
    const entry = consume(interactions, data.interaction)
    if (!entry) return json(res, 400, { error: 'expired_request' })
    const code = random()
    if (!transient(codes, code, entry, 90_000)) return json(res, 429, { error: 'temporarily_unavailable' })
    const redirect = new URL(entry.redirect)
    redirect.search = new URLSearchParams({ code, state: entry.state, iss: issuer })
    res.writeHead(302, { location: redirect.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
    return res.end()
  }
  if (req.method === 'POST' && path === '/token') {
    const data = await body(req, 'application/x-www-form-urlencoded')
    const entry = consume(codes, data.code)
    if (!entry || data.grant_type !== 'authorization_code' || data.client_id !== entry.client ||
        data.redirect_uri !== entry.redirect ||
        (data.resource !== undefined && data.resource !== resource()) ||
        !/^[\w.~-]{43,128}$/.test(data.code_verifier ?? '') ||
        !equal(createHash('sha256').update(data.code_verifier).digest('base64url'), entry.challenge)) {
      return json(res, 400, { error: 'invalid_grant' })
    }
    const token = random()
    if (!transient(tokens, token, { client: entry.client }, 20 * 60_000)) {
      return json(res, 429, { error: 'temporarily_unavailable' })
    }
    return json(res, 200, {
      access_token: token, token_type: 'Bearer', scope,
      expires_in: Math.floor((tokens.get(token).expires - Date.now()) / 1000),
    })
  }
  return json(res, 404, { error: 'not_found' })
}

async function introspect(req, res) {
  if (req.method !== 'POST' || req.url !== '/introspect') return json(res, 404, { error: 'not_found' })
  const expected = 'Basic ' + Buffer.from(`remotedesk:${introspectionSecret}`).toString('base64')
  if (!equal(req.headers.authorization ?? '', expected)) return json(res, 401, { error: 'invalid_client' })
  const data = await body(req, 'application/x-www-form-urlencoded')
  const entry = tokens.get(data.token)
  return json(res, 200, entry?.expires > Date.now() ? {
    active: true, iss: issuer, sub: owner, aud: resource(), scope,
    client_id: entry.client, exp: Math.floor(entry.expires / 1000),
  } : { active: false })
}

function loopback(port, handle) {
  return createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) json(res, 400, { error: 'invalid_request' })
      else res.destroy()
    })
  }).listen(port, '127.0.0.1')
}

const gateway = loopback(namedHost ? 40126 : 0, route)
const tokenCheck = loopback(0, introspect)
await Promise.all([once(tokenCheck, 'listening'), once(gateway, 'listening')])
const childEnv = { ...process.env }
delete childEnv.REMOTEDESK_PILOT_TUNNEL_TOKEN
delete childEnv.TUNNEL_TOKEN
delete childEnv.REMOTEDESK_PILOT_SSH_KEY
delete childEnv.REMOTEDESK_PILOT_SSH_TARGET
const edgeCmd = useSsh ? 'ssh' : transportOrCloudflared
const edgeArgs = useSsh
  ? [
      '-i', sshKey, '-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes',
      '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=3',
      '-R', `127.0.0.1:40126:127.0.0.1:${gateway.address().port}`, sshTarget,
    ]
  : namedHost
    ? ['tunnel', '--no-autoupdate', 'run']
    : ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${gateway.address().port}`]
const edge = spawn(edgeCmd, edgeArgs, {
  windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
  env: !useSsh && namedHost ? { ...childEnv, TUNNEL_TOKEN: tunnelToken } : childEnv,
})
let desktopChild
function stop() {
  edge.kill()
  gateway.close()
  tokenCheck.close()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
const edgeReady = new AbortController()
const timeout = setTimeout(() => {
  edgeReady.abort()
  console.error('O HTTPS não chegou a este RemoteDesk. Confira o túnel e, se aplicável, o DNS.')
  stop()
  process.exitCode = 1
}, 120_000)
edge.once('error', () => { clearTimeout(timeout); stop(); console.error(`Não foi possível executar ${edgeCmd}.`); process.exitCode = 1 })
edge.once('exit', () => { clearTimeout(timeout); edgeReady.abort(); gateway.close(); tokenCheck.close() })
let output = ''
if (useSsh) {
  issuer = `https://${namedHost}`
  loadClients()
  void startDesktop()
} else {
  edge.stderr.on('data', chunk => {
    if (issuer) return
    output = (output + chunk.toString()).slice(-4096)
    const address = namedHost
      ? output.includes('Registered tunnel connection') && `https://${namedHost}`
      : output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)?.[0]
    if (!address) return
    issuer = address
    loadClients()
    void startDesktop()
  })
}

async function startDesktop() {
  while (!edgeReady.signal.aborted) {
    const metadata = await publicMetadata()
    if (metadata?.remotedesk_pilot_instance === instance && metadata.issuer === issuer) break
    await new Promise(resolve => setTimeout(resolve, 750))
  }
  if (edgeReady.signal.aborted) return
  clearTimeout(timeout)
  desktopChild = spawn(desktop, [], {
    windowsHide: true, stdio: 'ignore', env: {
      ...childEnv, REMOTEDESK_MCP_PUBLIC_URL: resource(), REMOTEDESK_MCP_PORT: '40124',
      REMOTEDESK_MCP_ISSUER: issuer, REMOTEDESK_MCP_INTROSPECTION_URL: `http://127.0.0.1:${tokenCheck.address().port}/introspect`,
      REMOTEDESK_MCP_OAUTH_CLIENT_ID: 'remotedesk', REMOTEDESK_MCP_OAUTH_CLIENT_SECRET: introspectionSecret,
      REMOTEDESK_MCP_OAUTH_SUBJECT: owner,
      REMOTEDESK_MCP_PILOT_APPROVAL_CODE: password, REMOTEDESK_MCP_PILOT_DEADLINE_MS: String(deadline),
    },
  })
  desktopChild.on('error', () => { console.error('Não foi possível abrir o RemoteDesk atualizado.'); stop(); process.exitCode = 1 })
  console.log(`URL HTTPS: ${resource()}`)
}

async function publicMetadata() {
  const url = `${issuer}/.well-known/oauth-authorization-server`
  const signal = AbortSignal.any([edgeReady.signal, AbortSignal.timeout(3500)])
  if (namedHost) {
    return fetch(url, { redirect: 'error', signal })
      .then(response => response.ok ? response.json() : null).catch(() => null)
  }
  // Use Cloudflare DNS for its temporary hostname without changing the Windows resolver.
  return new Promise(resolve => {
    let payload = ''
    const probe = httpsGet(url, {
      signal, family: 4,
      lookup: (host, _options, callback) => quickDns.resolve4(host, (error, addresses) => {
        callback(error, addresses?.[0], 4)
      }),
    }, response => {
      response.setEncoding('utf8')
      response.on('data', chunk => {
        payload += chunk
        if (payload.length > 8192) response.destroy()
      })
      response.on('error', () => resolve(null))
      response.on('close', () => resolve(null))
      response.on('end', () => {
        try { resolve(response.statusCode === 200 ? JSON.parse(payload) : null) }
        catch { resolve(null) }
      })
    })
    probe.on('error', () => resolve(null))
  })
}
setTimeout(stop, deadline - Date.now()).unref()
