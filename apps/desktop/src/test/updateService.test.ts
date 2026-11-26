import { describe, it, expect, vi, beforeEach } from 'vitest'
import { isNewer, checkAppUpdate } from '../services/updateService'

describe('updateService', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('correctly compares semantic versions', () => {
    expect(isNewer('0.1.1', '0.1.2')).toBe(true)
    expect(isNewer('0.1.1', '0.2.0')).toBe(true)
    expect(isNewer('0.1.1', '1.0.0')).toBe(true)
    expect(isNewer('v0.1.1', '0.1.2')).toBe(true)

    expect(isNewer('0.1.1', '0.1.1')).toBe(false)
    expect(isNewer('0.1.2', '0.1.1')).toBe(false)
    expect(isNewer('1.0.0', '0.9.9')).toBe(false)
    expect(isNewer('0.1.1', '')).toBe(false)
    expect(isNewer('0.1.1', '0.1.02')).toBe(false)
    expect(isNewer('0.1.1', '0.1.2-preview')).toBe(false)
  })

  it('fetches update info via http fallback and returns update availability', async () => {
    const mockData = {
      version: '0.1.2',
      available: true,
      filename: 'Domus-RemoteDesk-Setup-0.1.2.exe',
      size: 52428800,
      sha256: 'a'.repeat(64),
      downloadUrl: '/download',
    }

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => mockData,
    } as unknown as Response)

    const res = await checkAppUpdate('https://desk.reolicodeapi.com', '0.1.1')
    expect(res.updateAvailable).toBe(true)
    expect(res.latestVersion).toBe('0.1.2')
    expect(res.currentVersion).toBe('0.1.1')
    expect(res.downloadUrl).toBe('https://desk.reolicodeapi.com/download')
    expect(fetch).toHaveBeenCalledWith('https://desk.reolicodeapi.com/download/info', expect.objectContaining({ redirect: 'error' }))
  })

  it.each([
    { downloadUrl: 'https://other.example.invalid/download' },
    { downloadUrl: '/download?query=1' },
    { sha256: null },
    { sha256: 'z'.repeat(64) },
    { version: '0.1.2-preview' },
  ])('rejects unsuitable update metadata', async overrides => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ version: '0.1.2', available: true, downloadUrl: '/download', sha256: 'a'.repeat(64), ...overrides }),
    } as Response)
    await expect(checkAppUpdate('https://desk.reolicodeapi.com', '0.1.1')).rejects.toThrow()
  })
})
