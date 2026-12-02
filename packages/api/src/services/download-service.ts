import { createHash } from 'node:crypto'
import { existsSync, readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { API_VERSION } from '../server.js'

export interface InstallerInfo {
  name: string
  version: string
  buildDate: string
  platform: 'windows-x64'
  available: boolean
  filename?: string
  size?: number
  sha256?: string
  updateSignature?: string
  downloadUrl: string
}

export function defaultDownloadsDir(): string {
  if (process.env.DOWNLOADS_DIR?.trim()) {
    return resolve(process.env.DOWNLOADS_DIR.trim())
  }
  if (process.env.NODE_ENV === 'production') {
    return '/app/downloads'
  }
  return resolve(process.cwd(), 'data/downloads')
}

export function findLatestInstaller(dir = defaultDownloadsDir()): {
  filePath: string
  filename: string
  version: string
  size: number
  mtime: Date
  sha256: string
} | null {
  if (!existsSync(dir)) return null

  try {
    const entries = readdirSync(dir)
    const filenamePattern = /^Domus(?: |-)(?:RemoteDesk)(?:_|-)(\d+\.\d+\.\d+)(?:_x64)?-setup\.exe$/i

    // Ordena pelo mtime mais recente
    const stats = entries
      .map(filename => {
        const version = filename.match(filenamePattern)?.[1]
        if (!version) return null
        const filePath = join(dir, filename)
        try {
          const stat = statSync(filePath)
          return stat.isFile() ? { filename, version, filePath, size: stat.size, mtime: stat.mtime } : null
        } catch {
          return null
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null && item.size > 0)
      .sort((a, b) => b.mtime.getTime() - a.mtime.getTime())

    if (!stats.length) return null
    const latest = stats[0]

    // Cache simples do SHA256 ao lado do arquivo (.sha256)
    const hashCachePath = `${latest.filePath}.sha256`
    let sha256 = ''
    if (existsSync(hashCachePath)) {
      try {
        const cached = readFileSync(hashCachePath, 'utf8').trim()
        if (/^[\da-f]{64}$/i.test(cached)) sha256 = cached
      } catch {}
    }

    if (!sha256) {
      try {
        const buffer = readFileSync(latest.filePath)
        sha256 = createHash('sha256').update(buffer).digest('hex')
        try {
          writeFileSync(hashCachePath, sha256, 'utf8')
        } catch {}
      } catch {
        sha256 = ''
      }
    }

    return {
      filePath: latest.filePath,
      filename: latest.filename,
      version: latest.version,
      size: latest.size,
      mtime: latest.mtime,
      sha256,
    }
  } catch {
    return null
  }
}

export function getAuthoredBuildDate(): string {
  try {
    const candidates = [
      join(process.cwd(), 'packages/api/src/build-info.json'),
      join(process.cwd(), 'packages/api/dist/build-info.json'),
      join(process.cwd(), 'dist/build-info.json'),
      join(process.cwd(), 'build-info.json'),
    ]
    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        const parsed = JSON.parse(readFileSync(candidate, 'utf8'))
        if (parsed.buildDate) return String(parsed.buildDate)
      }
    }
  } catch {}
  return new Date().toISOString().slice(0, 10)
}

function installerSignature(filePath: string): string | undefined {
  const sidecar = `${filePath}.sig`
  try {
    const stat = statSync(sidecar)
    if (!stat.isFile() || stat.size > 4096) return
    const contents = readFileSync(sidecar, 'utf8').trim()
    if (/^[A-Za-z0-9+/=]{80,4096}$/.test(contents)) return contents
  } catch {}
}

export function getDownloadMetadata(dir = defaultDownloadsDir()): InstallerInfo {
  const latest = findLatestInstaller(dir)
  const buildDate = getAuthoredBuildDate()

  if (!latest) {
    return {
      name: 'Domus RemoteDesk',
      version: API_VERSION,
      buildDate,
      platform: 'windows-x64',
      available: false,
      downloadUrl: '/download',
    }
  }

  return {
    name: 'Domus RemoteDesk',
    version: latest.version,
    buildDate: latest.mtime ? latest.mtime.toISOString().slice(0, 10) : buildDate,
    platform: 'windows-x64',
    available: true,
    filename: latest.filename,
    size: latest.size,
    sha256: latest.sha256,
    updateSignature: installerSignature(latest.filePath),
    downloadUrl: '/download',
  }
}
