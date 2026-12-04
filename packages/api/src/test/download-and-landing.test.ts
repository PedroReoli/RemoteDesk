import { describe, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { API_VERSION, buildServer } from '../server.js'
import {
  LANDING_CANONICAL_PATH,
  LANDING_DEMO_CODE,
  LANDING_DEMO_CODE_RAW,
  LANDING_DESCRIPTION,
  LANDING_LOCALE,
  LANDING_OG_TYPE,
  LANDING_THEME_COLOR,
  LANDING_TITLE,
} from '../routes/landing/constants.js'
import { landingStyles } from '../routes/landing/styles.js'

describe('Landing Page and Installer Download', () => {
  it('serves the public contract with fresh script and style nonces and strict production headers', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('JWT_SECRET', randomBytes(32).toString('hex'))
    const app = buildServer({ logger: false })
    try {
      const [health, landing, next, script, docs, openapi, info, invite] = await Promise.all([
        '/healthz', '/site', '/site', '/assets/landing.js', '/docs/', '/openapi.json', '/download/info', '/convite',
      ].map(url => app.inject({ url })))
      expect(invite.headers['cache-control']).toBe('no-store')
      expect(invite.headers['referrer-policy']).toBe('no-referrer')
      expect(invite.headers['x-robots-tag']).toBe('noindex')
      expect(invite.body).toContain('Prestar suporte')
      for (const response of [health, landing, next, script, docs, openapi, info, invite]) {
        expect(response.statusCode).toBe(200)
        expect(response.headers['strict-transport-security']).toContain('max-age=31536000')
        const csp = String(response.headers['content-security-policy'])
        expect(csp).toContain("script-src-attr 'none'")
        expect(csp).toContain("style-src-attr 'none'")
        expect(csp).not.toMatch(/'unsafe-inline'|'unsafe-eval'/)
      }

      const nonces = [landing, next].map(response => {
        const csp = String(response.headers['content-security-policy'])
        const script = response.body.match(/<script src="\/assets\/landing\.js" nonce="([a-f0-9]{32})"><\/script>/)?.[1]
        const style = response.body.match(/<style nonce="([a-f0-9]{32})">/)?.[1]
        expect(script).toBeDefined()
        expect(style).toBeDefined()
        expect(csp).toMatch(new RegExp(`(?:^|;)\\s*script-src [^;]*'nonce-${script}'`))
        expect(csp).toMatch(new RegExp(`(?:^|;)\\s*style-src [^;]*'nonce-${style}'`))
        expect(response.body.match(/<script\b/g)).toHaveLength(1)
        expect(response.body).not.toMatch(/\sstyle=/i)
        expect(response.body).toContain('id="comparativo"')
        expect(response.body).toContain('id="faq"')
        expect(response.headers['cache-control']).toBe('no-store')
        return { script, style }
      })
      expect(nonces[0].script).not.toBe(nonces[1].script)
      expect(nonces[0].style).not.toBe(nonces[1].style)
      expect(script.headers['content-type']).toContain('application/javascript')
      expect(script.headers['x-content-type-options']).toBe('nosniff')
      expect(script.body).not.toContain(process.env.JWT_SECRET)
      expect(docs.body).toContain('swagger-ui-bundle.js')
      const swaggerStyleHash = "'sha256-RL3ie0nH+Lzz2YNqQN83mnU0J1ot4QL7b99vMdIX99w='"
      expect(docs.headers['content-security-policy']).toContain(swaggerStyleHash)
      expect(landing.headers['content-security-policy']).not.toContain(swaggerStyleHash)
      expect(openapi.json().paths).toHaveProperty(['/site', 'get', 'operationId'], 'getLandingPage')
      expect(info.json().downloadUrl).toBe('/download')
    } finally {
      await app.close()
      vi.unstubAllEnvs()
    }
  })

  it('serves the single-page LP-Domus inspired site at /site with the integrated contract', async () => {
    const app = buildServer({ logger: false })
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/site',
      })
      expect(res.statusCode).toBe(200)
      expect(res.headers['content-type']).toContain('text/html')
      const body = res.body
      expect(body).toContain(`<html lang="${LANDING_LOCALE}">`)
      expect(body).toContain(`<title>${LANDING_TITLE}</title>`)
      expect(body).toContain(`<meta name="description" content="${LANDING_DESCRIPTION}">`)
      expect(body).toContain(`<link rel="canonical" href="${LANDING_CANONICAL_PATH}">`)
      expect(body).toContain(`<meta name="theme-color" content="${LANDING_THEME_COLOR}">`)
      expect(body).toContain(`<meta property="og:type" content="${LANDING_OG_TYPE}">`)
      expect(body).toContain(`<meta property="og:title" content="${LANDING_TITLE}">`)
      expect(body).toContain(`<meta property="og:url" content="${LANDING_CANONICAL_PATH}">`)
      expect(body).toContain(landingStyles.trim())
      expect(body).toContain('@media (prefers-reduced-motion: reduce)')
      expect(body).toContain(LANDING_DEMO_CODE)
      expect(body).toContain(`data-demo-code="${LANDING_DEMO_CODE_RAW}"`)
      expect(body).not.toContain('<script>')
      expect(body).toMatch(/<script src="\/assets\/landing\.js" nonce="[A-Za-z0-9+/=]+"><\/script>/)
      expect(body).toContain('href="/download"')
      expect(body).toContain('Baixar Domus RemoteDesk')
    } finally {
      await app.close()
    }
  })

  it('redirects root / to /site', async () => {
    const app = buildServer({ logger: false })
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/',
      })
      expect(res.statusCode).toBe(302)
      expect(res.headers.location).toBe('/site')
    } finally {
      await app.close()
    }
  })

  it('returns download metadata and handles missing installer gracefully', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'remotedesk-empty-dl-'))
    const prevEnv = process.env.DOWNLOADS_DIR
    process.env.DOWNLOADS_DIR = tempDir

    const app = buildServer({ logger: false })
    try {
      // 1. Info endpoint
      const infoRes = await app.inject({
        method: 'GET',
        url: '/download/info',
      })
      expect(infoRes.statusCode).toBe(200)
      const info = infoRes.json()
      expect(info.name).toBe('Domus RemoteDesk')
      expect(info.version).toBe(API_VERSION)
      expect(info.available).toBe(false)
      expect(info.downloadUrl).toBe('/download')
      expect(info.changelog[0]).toMatchObject({ version: API_VERSION, changes: expect.arrayContaining([expect.any(String)]) })

      // 2. Download when unavailable -> 404
      const dlRes = await app.inject({
        method: 'GET',
        url: '/download',
      })
      expect(dlRes.statusCode).toBe(404)
      expect(dlRes.json().code).toBe('INSTALLER_NOT_FOUND')
    } finally {
      if (prevEnv !== undefined) process.env.DOWNLOADS_DIR = prevEnv
      else delete process.env.DOWNLOADS_DIR
      rmSync(tempDir, { recursive: true, force: true })
      await app.close()
    }
  })

  it('streams the .exe when installer is present', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'remotedesk-dl-'))
    const prevEnv = process.env.DOWNLOADS_DIR
    process.env.DOWNLOADS_DIR = tempDir

    const mockExe = join(tempDir, 'Domus-RemoteDesk-0.1.1-Setup.exe')
    const fakePayload = Buffer.from('MZ-FAKE-WINDOWS-EXECUTABLE-DATA-FOR-TESTING')
    writeFileSync(mockExe, fakePayload)

    const app = buildServer({ logger: false })
    try {
      // 1. Info endpoint reflects presence
      const infoRes = await app.inject({
        method: 'GET',
        url: '/download/info',
      })
      expect(infoRes.statusCode).toBe(200)
      const info = infoRes.json()
      expect(info.available).toBe(true)
      expect(info.version).toBe('0.1.1')
      expect(info.changelog).toEqual([])
      expect(info.filename).toBe('Domus-RemoteDesk-0.1.1-Setup.exe')
      expect(info.size).toBe(fakePayload.length)
      expect(info.sha256).toBeTruthy()
      expect(info.sha256.length).toBe(64)
      expect(info.updateSignature).toBeUndefined()
      writeFileSync(`${mockExe}.sig`, 's'.repeat(100))
      const signed = await app.inject({ url: '/download/info' })
      expect(signed.json().updateSignature).toBe('s'.repeat(100))
      writeFileSync(`${mockExe}.sig`, 's'.repeat(4097))
      expect((await app.inject({ url: '/download/info' })).json().updateSignature).toBeUndefined()

      // 2. Direct download streams binary with headers
      const dlRes = await app.inject({
        method: 'GET',
        url: '/download',
      })
      expect(dlRes.statusCode).toBe(200)
      expect(dlRes.headers['content-type']).toBe('application/vnd.microsoft.portable-executable')
      expect(dlRes.headers['content-disposition']).toContain('Domus-RemoteDesk-0.1.1-Setup.exe')
      expect(dlRes.rawPayload.equals(fakePayload)).toBe(true)

      // 3. /download/latest alias behaves identically
      const latestRes = await app.inject({
        method: 'GET',
        url: '/download/latest',
      })
      expect(latestRes.statusCode).toBe(200)
      expect(latestRes.rawPayload.equals(fakePayload)).toBe(true)
    } finally {
      if (prevEnv !== undefined) process.env.DOWNLOADS_DIR = prevEnv
      else delete process.env.DOWNLOADS_DIR
      rmSync(tempDir, { recursive: true, force: true })
      await app.close()
    }
  })
})
