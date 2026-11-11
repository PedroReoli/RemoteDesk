import type { FastifyPluginAsync } from 'fastify'

const store = new Map<string, { status: number; body: unknown; ts: number }>()
const TTL_MS = 24 * 60 * 60 * 1000

export const idempotencyPlugin: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', async (request, reply) => {
    if (request.method !== 'POST') return
    const key = request.headers['idempotency-key'] as string | undefined
    if (!key) return
    const cached = store.get(key)
    if (cached && Date.now() - cached.ts < TTL_MS) {
      return reply.status(cached.status).send(cached.body)
    }
  })
  fastify.addHook('onSend', async (request, reply, payload) => {
    if (request.method !== 'POST') return
    const key = request.headers['idempotency-key'] as string | undefined
    if (!key) return
    if (reply.statusCode >= 200 && reply.statusCode < 300) {
      try {
        store.set(key, { status: reply.statusCode, body: JSON.parse(payload as string), ts: Date.now() })
      } catch {
        store.set(key, { status: reply.statusCode, body: payload, ts: Date.now() })
      }
    }
  })
}
