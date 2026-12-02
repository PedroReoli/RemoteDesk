// Temporary HTTPS/OAuth pilot for the diagnostic endpoint. All grants are held in memory.
import { spawn } from 'node:child_process'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { createServer, request as forward } from 'node:http'
import { once } from 'node:events'
import { isAbsolute } from 'node:path'

const [cloudflared, desktop] = process.argv.slice(2)
if (!cloudflared || !desktop || !isAbsolute(cloudflared) || !isAbsolute(desktop)) {
  throw new Error('Informe os caminhos absolutos do cloudflared e do RemoteDesk instalado.')
}
const scope = 'remotedesk:diagnostics'
const owner = 'local-pilot-owner'
const random = () => randomBytes(32).toString('base64url')
const digest = value => createHash('sha256').update(value).digest()
const equal = (first, second) => timingSafeEqual(digest(first), digest(second))
const password = random()
const introspectionSecret = random()
const deadline = Date.now() + 30 * 60_000
const clients = new Map()
const interactions = new Map()
const codes = new Map()
const tokens = new Map()
let attempts = 0
let issuer

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

function page(res, html) {
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
    'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
  })
  res.end(`<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width"><title>RemoteDesk</title><main>${html}</main></html>`)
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
  if (['/mcp', '/.well-known/oauth-protected-resource/mcp'].includes(path)) {
    if (url.search || !['GET', 'POST'].includes(req.method)) return json(res, 404, { error: 'not_found' })
    return proxy(req, res, path)
  }
  if (req.method === 'GET' && path === '/.well-known/oauth-authorization-server') {
    return json(res, 200, {
      issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
      registration_endpoint: `${issuer}/register`, introspection_endpoint: `${issuer}/introspect`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      introspection_endpoint_auth_methods_supported: ['client_secret_basic'],
      authorization_response_iss_parameter_supported: true, scopes_supported: [scope],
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
      return json(res, 400, { error: 'invalid_request' })
    }
    const id = random()
    if (!transient(interactions, id, { client, redirect, challenge, state }, 180_000)) {
      return json(res, 429, { error: 'temporarily_unavailable' })
    }
    return page(res, `<h1>Autorizar diagnóstico do RemoteDesk</h1><p>Esta autorização permite consultar a versão e o estado do servidor durante o teste.</p><form action="/approve" method="post"><input type="hidden" name="interaction" value="${id}"><label>Código de autorização local <input type="password" name="password" required autocomplete="off"></label><button type="submit">Autorizar diagnóstico</button></form>`)
  }
  if (req.method === 'POST' && path === '/approve') {
    if (req.headers.origin !== issuer || attempts >= 25) return json(res, 403, { error: 'access_denied' })
    const data = await body(req, 'application/x-www-form-urlencoded')
    if (!equal(data.password || '', password)) {
      attempts++
      return page(res, '<h1>Código inválido</h1><p>Volte à página anterior e confira o código no painel local do RemoteDesk.</p>')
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
  if (req.method === 'POST' && path === '/introspect') {
    const expected = 'Basic ' + Buffer.from(`remotedesk:${introspectionSecret}`).toString('base64')
    if (!equal(req.headers.authorization ?? '', expected)) return json(res, 401, { error: 'invalid_client' })
    const data = await body(req, 'application/x-www-form-urlencoded')
    const entry = tokens.get(data.token)
    return json(res, 200, entry?.expires > Date.now() ? {
      active: true, iss: issuer, sub: owner, aud: resource(), scope,
      client_id: entry.client, exp: Math.floor(entry.expires / 1000),
    } : { active: false })
  }
  return json(res, 404, { error: 'not_found' })
}

const gateway = createServer((req, res) => {
  route(req, res).catch(() => {
    if (!res.headersSent) json(res, 400, { error: 'invalid_request' })
    else res.destroy()
  })
}).listen(0, '127.0.0.1')
await once(gateway, 'listening')
const edge = spawn(cloudflared, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${gateway.address().port}`], {
  windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
})
let desktopChild
function stop() {
  edge.kill()
  gateway.close()
  local.close()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
const local = createServer((req, res) => {
  if (req.method !== 'GET' || req.url !== '/' || req.headers.host !== '127.0.0.1:40125') {
    return json(res, 404, { error: 'not_found' })
  }
  return page(res, `<h1>Teste do RemoteDesk</h1><p>URL HTTPS para cadastrar: <code>${issuer ?? 'Aguardando HTTPS'}/mcp</code></p><p>Código de autorização local: <code>${password}</code></p><p>Use OAuth no cadastro. O código serve somente para esta sessão.</p>`)
}).listen(40125, '127.0.0.1')
local.on('error', () => { stop(); console.error('O painel local de teste não pôde iniciar.'); process.exitCode = 1 })
const timeout = setTimeout(() => { console.error('O HTTPS temporário não iniciou.'); stop(); process.exitCode = 1 }, 35_000)
edge.once('error', () => { clearTimeout(timeout); stop(); console.error('Não foi possível executar cloudflared.'); process.exitCode = 1 })
edge.once('exit', () => { clearTimeout(timeout); gateway.close(); local.close() })
let output = ''
edge.stderr.on('data', chunk => {
  if (issuer) return
  output = (output + chunk.toString()).slice(-4096)
  const address = output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)
  if (!address) return
  clearTimeout(timeout)
  issuer = address[0]
  desktopChild = spawn(desktop, [], {
    windowsHide: true, stdio: 'ignore', env: {
      ...process.env, REMOTEDESK_MCP_PUBLIC_URL: resource(), REMOTEDESK_MCP_PORT: '40124',
      REMOTEDESK_MCP_ISSUER: issuer, REMOTEDESK_MCP_INTROSPECTION_URL: `${issuer}/introspect`,
      REMOTEDESK_MCP_OAUTH_CLIENT_ID: 'remotedesk', REMOTEDESK_MCP_OAUTH_CLIENT_SECRET: introspectionSecret,
      REMOTEDESK_MCP_OAUTH_SUBJECT: owner,
    },
  })
  desktopChild.on('error', () => { console.error('Não foi possível abrir o RemoteDesk atualizado.'); stop(); process.exitCode = 1 })
  console.log(`URL HTTPS: ${resource()}\nPainel local: http://127.0.0.1:40125/`)
})
setTimeout(stop, deadline - Date.now()).unref()
