import Fastify from 'fastify'
import cors from '@fastify/cors'

const server = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || 'info',
  },
})

await server.register(cors, {
  origin: true,
})

// Rota de Healthcheck para a VPS e CLI Ops
server.get('/health', async () => {
  return {
    status: 'ok',
    service: 'domus-remotedesk-api',
    timestamp: new Date().toISOString(),
    version: '0.1.0',
  }
})

// Rota de Auditoria de Sessões (RELATORIO-TIME-v2 §4 Fase 4)
server.post('/sessions/audit', async (request, reply) => {
  const payload = request.body as any
  server.log.info({ audit: payload }, 'Evento de auditoria registrado')
  return reply.status(201).send({ recorded: true, timestamp: new Date().toISOString() })
})

const start = async () => {
  try {
    const port = Number(process.env.PORT) || 3001
    await server.listen({ port, host: '0.0.0.0' })
    console.log(`🚀 Domus RemoteDesk API rodando na porta ${port}`)
  } catch (err) {
    server.log.error(err)
    process.exit(1)
  }
}

start()
