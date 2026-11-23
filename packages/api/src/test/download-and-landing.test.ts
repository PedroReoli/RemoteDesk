import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { buildServer } from '../server.js'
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
      expect(info.version).toBe('0.1.1')
      expect(info.available).toBe(false)
      expect(info.downloadUrl).toBe('/download')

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
      expect(info.filename).toBe('Domus-RemoteDesk-0.1.1-Setup.exe')
      expect(info.size).toBe(fakePayload.length)
      expect(info.sha256).toBeTruthy()
      expect(info.sha256.length).toBe(64)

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
