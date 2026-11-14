import type { FastifyInstance, FastifyPluginAsync } from 'fastify'

const supportedRequestPath = /^\/api\/v1\/session-requests\/?$/
const loginPath = /^\/api\/v1\/auth\/login\/?$/

function isMutation(method: string): boolean {
  return method === 'POST' || method === 'PATCH' || method === 'PUT'
}

/**
 * Rejects unsupported replay semantics. Session requests implement their own
 * operator-scoped, transactional idempotency after authorization.
 */
export function registerIdempotencyHooks(fastify: FastifyInstance) {
  fastify.addHook('preHandler', async (request, reply) => {
    if (!isMutation(request.method) || !request.headers['idempotency-key']) return
    const path = request.url.split('?')[0]
    if (loginPath.test(path) || supportedRequestPath.test(path)) return
    if (path.startsWith('/api/v1/')) {
      return reply.status(503).send({
        error: 'Idempotency is unavailable for this operation',
        code: 'IDEMPOTENCY_UNAVAILABLE',
      })
    }
  })
}

export const idempotencyPlugin: FastifyPluginAsync = async fastify => {
  registerIdempotencyHooks(fastify)
}

export default idempotencyPlugin
