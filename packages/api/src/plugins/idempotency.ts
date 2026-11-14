import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify'

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000

interface Entry {
  status: number
  body: unknown
  headers: Record<string, string>
  bodyHash: string
  createdAt: number
  requestId: string
}

function sha256(data: string): string {
  return createHash('sha256').update(data).digest('hex')
}

function stableStringify(value: unknown): string {
  if (value === undefined) return ''
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? ''
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`
}

export function bodyHashOf(body: unknown): string {
  return sha256(stableStringify(body ?? ''))
}

function compositeKey(idempotencyKey: string, method: string, url: string, bodyHash: string): string {
  return sha256(`${idempotencyKey}|${method.toUpperCase()}|${url.split('?')[0]}|${bodyHash}`)
}

// ---- Persistent store: Postgres (via prisma raw) with file+memory fallback ----
class DurableStore {
  private mem = new Map<string, Entry>()
  private filePath: string | null = null
  private prisma: unknown = null

  constructor(prisma: unknown) {
    this.prisma = prisma
    try {
      const dir = join(process.cwd(), 'data')
      if (process.env.VITEST || process.env.NODE_ENV === 'test') {
        // Test isolation: each app instance gets a fresh memory store
        this.filePath = null
      } else {
        mkdirSync(dir, { recursive: true })
        this.filePath = join(dir, 'idempotency.json')
        this.loadFile()
      }
    } catch {
      this.filePath = null
    }
    // Best-effort DDL when prisma is available
    void this.ensureTable().catch(() => {})
    // Periodic purge
    const t = setInterval(() => this.purge().catch(() => {}), 60_60_1000)
    if (typeof (t as unknown as { unref?: () => void }).unref === 'function') {
      ;(t as unknown as { unref: () => void }).unref()
    }
  }

  private loadFile() {
    if (!this.filePath || !existsSync(this.filePath)) return
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as Record<string, Entry>
      const now = Date.now()
      for (const [k, v] of Object.entries(raw)) {
        if (now - v.createdAt < IDEMPOTENCY_TTL_MS) this.mem.set(k, v)
      }
    } catch { /* ignore */ }
  }

  private saveFile() {
    if (!this.filePath) return
    try {
      writeFileSync(this.filePath, JSON.stringify(Object.fromEntries(this.mem)), 'utf8')
    } catch { /* ignore */ }
  }

  private async ensureTable(): Promise<void> {
    const p = this.prisma as {
      $executeRawUnsafe?: (sql: string) => Promise<unknown>
      $executeRaw?: unknown
    } | null
    if (!p || typeof p.$executeRawUnsafe !== 'function') return
    await p.$executeRawUnsafe(
      `CREATE TABLE IF NOT EXISTS idempotency_keys (
        key TEXT PRIMARY KEY,
        status INTEGER NOT NULL,
        body JSONB,
        headers JSONB,
        body_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        request_id TEXT
      )`,
    )
    await p.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys (created_at)`,
    )
  }

  async get(key: string): Promise<Entry | null> {
    // Try Postgres first
    const p = this.prisma as {
      $queryRawUnsafe?: (sql: string, ...args: unknown[]) => Promise<Array<Record<string, unknown>>>
    } | null
    if (p && typeof p.$queryRawUnsafe === 'function') {
      try {
        const rows = await p.$queryRawUnsafe(
          `SELECT status, body, headers, body_hash AS "bodyHash", created_at AS "createdAt", request_id AS "requestId"
           FROM idempotency_keys WHERE key = $1`,
          key,
        )
        const row = rows?.[0]
        if (row) {
          const createdAt = new Date(row.createdAt as string).getTime()
          if (Date.now() - createdAt >= IDEMPOTENCY_TTL_MS) {
            await this.del(key).catch(() => {})
            return null
          }
          return {
            status: Number(row.status),
            body: row.body,
            headers: (row.headers as Record<string, string>) ?? {},
            bodyHash: String(row.bodyHash ?? ''),
            createdAt,
            requestId: String(row.requestId ?? ''),
          }
        }
      } catch { /* fallback to memory */ }
    }
    const hit = this.mem.get(key) ?? null
    if (hit && Date.now() - hit.createdAt >= IDEMPOTENCY_TTL_MS) {
      this.mem.delete(key)
      this.saveFile()
      return null
    }
    return hit
  }

  async set(key: string, entry: Entry): Promise<void> {
    this.mem.set(key, entry)
    this.saveFile()
    const p = this.prisma as {
      $executeRawUnsafe?: (sql: string, ...args: unknown[]) => Promise<unknown>
    } | null
    if (p && typeof p.$executeRawUnsafe === 'function') {
      try {
        await p.$executeRawUnsafe(
          `INSERT INTO idempotency_keys (key, status, body, headers, body_hash, created_at, request_id)
           VALUES ($1,$2,$3::jsonb,$4::jsonb,$5,NOW(),$6)
           ON CONFLICT (key) DO NOTHING`,
          key,
          entry.status,
          JSON.stringify(entry.body ?? null),
          JSON.stringify(entry.headers ?? {}),
          entry.bodyHash,
          entry.requestId,
        )
      } catch { /* ignore, memory+file already durable */ }
    }
  }

  async del(key: string): Promise<void> {
    this.mem.delete(key)
    this.saveFile()
    const p = this.prisma as {
      $executeRawUnsafe?: (sql: string, ...args: unknown[]) => Promise<unknown>
    } | null
    if (p && typeof p.$executeRawUnsafe === 'function') {
      try {
        await p.$executeRawUnsafe(`DELETE FROM idempotency_keys WHERE key = $1`, key)
      } catch { /* ignore */ }
    }
  }

  private async purge(): Promise<void> {
    const cutoff = Date.now() - IDEMPOTENCY_TTL_MS
    for (const [k, v] of this.mem) {
      if (v.createdAt < cutoff) this.mem.delete(k)
    }
    this.saveFile()
    const p = this.prisma as {
      $executeRawUnsafe?: (sql: string, ...args: unknown[]) => Promise<unknown>
    } | null
    if (p && typeof p.$executeRawUnsafe === 'function') {
      try {
        await p.$executeRawUnsafe(
          `DELETE FROM idempotency_keys WHERE created_at < NOW() - INTERVAL '24 hours'`,
        )
      } catch { /* ignore */ }
    }
  }
}

function requestUrl(request: FastifyRequest): string {
  const raw = (request.raw as unknown as { url?: string })?.url
  return raw || request.url || ''
}

/** Hooks on the ROOT instance (avoids encapsulation issues with server.register). */
export function registerIdempotencyHooks(fastify: FastifyInstance, prisma?: unknown) {
  const store = new DurableStore(prisma ?? (fastify as unknown as { prisma?: unknown }).prisma ?? null)

  fastify.addHook('preHandler', async (request, reply) => {
    if (request.method !== 'POST' && request.method !== 'PATCH' && request.method !== 'PUT') return
    if (request.url.split('?')[0] === '/api/v1/auth/login') return
    // This one operation handles idempotency inside its authorized database transaction.
    if (request.method === 'POST' && /^\/api\/v1\/session-requests\/?$/.test(request.url.split('?')[0])) return
    const key = request.headers['idempotency-key'] as string | undefined
    if (!key) return
    // The store is not scoped to an authenticated principal and runs before route guards.
    // Disable it for protected routes until replay can be performed after authorization.
    if (request.url.split('?')[0].startsWith('/api/v1/')) {
      return reply.status(503).send({ error: 'Idempotency is temporarily unavailable', code: 'IDEMPOTENCY_UNAVAILABLE' })
    }
    const bodyHash = bodyHashOf(request.body)
    const ckey = compositeKey(key, request.method, requestUrl(request), bodyHash)
    const hit = await store.get(ckey)
    if (hit) {
      reply.header('x-idempotent-replayed', 'true')
      if (hit.headers['content-type']) reply.header('content-type', hit.headers['content-type'])
      return reply.status(hit.status).send(hit.body)
    }
    // Same raw key but different hash => check any previous entry for this raw key namespace
    // We store a sidecar mapping rawKey -> first bodyHash in memory/file via special entry
    const firstHashKey = `first-hash:${key}`
    const first = await store.get(firstHashKey)
    if (first && first.bodyHash !== bodyHash) {
      return reply.status(422).send({
        error: 'Idempotency-Key already used with a different payload',
        code: 'IDEMPOTENCY_KEY_REUSE',
      })
    }
    if (!first) {
      await store.set(firstHashKey, {
        status: 200,
        body: { marker: true },
        headers: {},
        bodyHash,
        createdAt: Date.now(),
        requestId: request.id,
      })
    }
    ;(request as unknown as { _idemKey?: string; _idemBodyHash?: string })._idemKey = ckey
    ;(request as unknown as { _idemBodyHash?: string })._idemBodyHash = bodyHash
  })

  fastify.addHook('onSend', async (request, reply, payload) => {
    if (request.method !== 'POST' && request.method !== 'PATCH' && request.method !== 'PUT') return payload
    const ckey = (request as unknown as { _idemKey?: string })._idemKey
    const bodyHash = (request as unknown as { _idemBodyHash?: string })._idemBodyHash
    if (!ckey || !bodyHash) return payload
    if (reply.statusCode >= 200 && reply.statusCode < 300) {
      let body: unknown = payload
      try {
        body = JSON.parse(payload as string)
      } catch { /* keep raw */ }
      const headers: Record<string, string> = {}
      const ct = reply.getHeader('content-type')
      if (typeof ct === 'string') headers['content-type'] = ct
      await store.set(ckey, {
        status: reply.statusCode,
        body,
        headers,
        bodyHash,
        createdAt: Date.now(),
        requestId: request.id || randomUUID(),
      }).catch(() => {})
    }
    return payload
  })
}

export const idempotencyPlugin: FastifyPluginAsync<{ prisma?: unknown }> = async (fastify, opts) => {
  registerIdempotencyHooks(fastify, opts?.prisma)
}

export default idempotencyPlugin
