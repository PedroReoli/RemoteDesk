import type { FastifyReply, FastifyRequest } from 'fastify'

// Remove only after identity, device authorization and host consent are enforced.
export async function remoteAccessUnavailable(_request: FastifyRequest, reply: FastifyReply) {
  return reply.status(503).send({ error: 'Remote access authorization is not available', code: 'REMOTE_ACCESS_UNAVAILABLE' })
}
