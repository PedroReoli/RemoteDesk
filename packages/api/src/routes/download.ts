import { createReadStream } from 'node:fs'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { findLatestInstaller, getDownloadMetadata } from '../services/download-service.js'

export const downloadRoutes: FastifyPluginAsync = async (app) => {
  // Metadados do instalador para o site e auto-updater
  app.get('/download/info', {
    schema: {
      operationId: 'getDownloadInfo',
      summary: 'Metadados e versão do instalador Windows oficial',
      tags: ['download'],
      response: {
        200: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            version: { type: 'string' },
            buildDate: { type: 'string' },
            platform: { type: 'string' },
            available: { type: 'boolean' },
            filename: { type: 'string' },
            size: { type: 'number' },
            sha256: { type: 'string' },
            downloadUrl: { type: 'string' },
          },
        },
      },
    },
  }, async (_request, reply) => {
    return reply
      .header('cache-control', 'public, max-age=30')
      .send(getDownloadMetadata())
  })

  // Download direto do executável Windows
  const handleDownload = async (_request: FastifyRequest, reply: FastifyReply) => {
    const installer = findLatestInstaller()
    if (!installer) {
      return reply.code(404).send({
        error: 'Instalador oficial para Windows ainda não publicado nesta versão.',
        code: 'INSTALLER_NOT_FOUND',
        infoUrl: '/download/info',
      })
    }

    return reply
      .header('content-type', 'application/vnd.microsoft.portable-executable')
      .header('content-disposition', `attachment; filename="${installer.filename}"`)
      .header('content-length', installer.size)
      .header('cache-control', 'public, max-age=60')
      .send(createReadStream(installer.filePath))
  }

  app.get('/download', {
    schema: {
      operationId: 'downloadInstaller',
      summary: 'Download direto do instalador Domus RemoteDesk (.exe)',
      tags: ['download'],
    },
  }, handleDownload)

  app.get('/download/latest', {
    schema: {
      operationId: 'downloadLatestInstaller',
      summary: 'Alias para download do executável mais recente',
      tags: ['download'],
    },
  }, handleDownload)
}
