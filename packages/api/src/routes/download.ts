import { createReadStream } from 'node:fs'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import { findLatestInstaller, getDownloadMetadata } from '../services/download-service.js'
import { releaseNotesFor } from '../services/release-notes.js'

const installerResponse = {
  200: {
    description: 'Instalador Windows x64, enviado como anexo.',
    content: { 'application/vnd.microsoft.portable-executable': { schema: { type: 'string', format: 'binary' } } },
  },
  404: {
    description: 'Nenhum instalador disponível.',
    type: 'object',
    required: ['error', 'code', 'infoUrl'],
    properties: { error: { type: 'string' }, code: { type: 'string', enum: ['INSTALLER_NOT_FOUND'] }, infoUrl: { type: 'string', example: '/download/info' } },
  },
}

export const downloadRoutes: FastifyPluginAsync = async (app) => {
  // Metadados do instalador para o site e auto-updater
  app.get('/download/info', {
    schema: {
      operationId: 'getDownloadInfo',
      summary: 'Metadados e versão do instalador Windows oficial',
      description: 'Verifique `available` antes de baixar. Quando disponível, `version` identifica o instalador servido e `sha256` permite verificar o binário. Releases assinados incluem também `updateSignature`. Sem instalador, `version` indica o release da API e os campos do arquivo são omitidos.',
      tags: ['download'],
      response: {
        200: {
          type: 'object',
          required: ['name', 'version', 'buildDate', 'platform', 'available', 'downloadUrl'],
          properties: {
            name: { type: 'string' },
            version: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+$' },
            buildDate: { type: 'string', format: 'date' },
            platform: { type: 'string', enum: ['windows-x64'] },
            available: { type: 'boolean' },
            filename: { type: 'string' },
            size: { type: 'integer', minimum: 1, description: 'Tamanho em bytes.' },
            sha256: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' },
            updateSignature: { type: 'string', minLength: 80, maxLength: 4096, description: 'Assinatura Tauri que vincula o instalador à sua versão. Presente em releases assinados.' },
            downloadUrl: { type: 'string', example: '/download' },
            changelog: {
              type: 'array', maxItems: 3, description: 'Notas das versões recentes até a versão informada.',
              items: {
                type: 'object', required: ['version', 'changes'],
                properties: {
                  version: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+$' },
                  changes: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
      },
    },
  }, async (_request, reply) => {
    const metadata = getDownloadMetadata()
    return reply
      .header('cache-control', 'public, max-age=30')
      .send({ ...metadata, changelog: releaseNotesFor(metadata.version) })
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
      response: installerResponse,
    },
  }, handleDownload)

  app.get('/download/latest', {
    schema: {
      operationId: 'downloadLatestInstaller',
      summary: 'Alias para download do executável mais recente',
      tags: ['download'],
      response: installerResponse,
    },
  }, handleDownload)
}
