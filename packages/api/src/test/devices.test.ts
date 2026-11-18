import { describe, it, expect, beforeEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildServer } from '../server.js'
import { createMockPrisma } from './mockPrisma.js'

async function createCatalogFixture() {
  const prisma = createMockPrisma()
  await prisma.user.upsert({
    where: { id: 'catalog-admin' }, update: {},
    create: { id: 'catalog-admin', email: 'catalog-admin@example.invalid', name: 'Catalog Admin', role: 'ADMIN', isActive: true, passwordHash: 'test-only' },
  })
  const app = buildServer({ prisma, logger: false })
  await app.ready()
  const admin = { authorization: 'Bearer ' + app.jwt.sign({ sub: 'catalog-admin' }, { expiresIn: '15m' }) }
  return { app, admin }
}

describe('Machine Catalog API — Feature Coverage (Tier 1)', () => {
  let app: FastifyInstance
  let admin: { authorization: string }

  beforeEach(async () => {
    ;({ app, admin } = await createCatalogFixture())
  })

  it('[T1.1] GET /health returns 200 OK with service identifier and timestamp', async () => {
    const response = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'GET',
      url: '/healthz',
    })

    expect(response.statusCode).toBe(200)
    const json = JSON.parse(response.body)
    expect(json.status).toBe('ok')
    expect(json.service).toBe('domus-remotedesk-api')
    expect(json.version).toBe('0.1.1')
    expect(json.timestamp).toBeDefined()
  })

  it('[T1.2] POST /devices registers a new machine in the catalog (201 Created)', async () => {
    const payload = {
      id: '849 201 394',
      clientCompanyId: 'comp-acme-1',
      clientCompanyName: 'Acme Indústria Ltda',
      hostname: 'DESKTOP-FINANCEIRO',
      osName: 'Windows 11 Pro',
      osVersion: '23H2',
      publicKeyEd25519: '7f9c8d2a1e3b5f6a9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f',
      targetFps: 30,
      codec: 'h264',
      scaleFilter: 'bilinear',
    }

    const response = await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices',
      payload,
    })

    expect(response.statusCode).toBe(201)
    const device = JSON.parse(response.body)
    expect(device.id).toBe('849 201 394')
    expect(device.hostname).toBe('DESKTOP-FINANCEIRO')
    expect(device.isOnline).toBe(false) // Initial state before heartbeat
    expect(device.createdAt).toBeDefined()
  })

  it('[T1.3] GET /devices/:id returns the registered device record (200 OK)', async () => {
    // Enroll device
    await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices',
      payload: {
        id: '123 456 789',
        clientCompanyId: 'comp-1',
        hostname: 'HOST-01',
        osName: 'Windows 10',
        osVersion: '22H2',
        publicKeyEd25519: 'pubkey-abc',
      },
    })

    const response = await app.inject({
      headers: admin,
      method: 'GET',
      url: '/api/v1/devices/123 456 789',
    })

    expect(response.statusCode).toBe(200)
    const device = JSON.parse(response.body)
    expect(device.id).toBe('123 456 789')
    expect(device.hostname).toBe('HOST-01')
  })

  it('[T1.4] POST /devices/:id/heartbeat acknowledges presence and marks device online', async () => {
    // Enroll device
    await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices',
      payload: {
        id: '321 654 987',
        clientCompanyId: 'comp-1',
        hostname: 'HOST-HEARTBEAT',
        osName: 'Windows 11',
        osVersion: '24H2',
        publicKeyEd25519: 'pubkey-hb',
      },
    })

    const heartbeatResp = await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices/321 654 987/heartbeat',
    })

    expect(heartbeatResp.statusCode).toBe(200)
    const hbJson = JSON.parse(heartbeatResp.body)
    expect(hbJson.acknowledged).toBe(true)
    expect(hbJson.timestamp).toBeDefined()

    // Verify online state updated in catalog
    const getResp = await app.inject({
      headers: admin,
      method: 'GET',
      url: '/api/v1/devices/321 654 987',
    })
    const device = JSON.parse(getResp.body)
    expect(device.isOnline).toBe(true)
  })
})

describe('Machine Catalog API — Boundary & Error Handling (Tier 2)', () => {
  let app: FastifyInstance
  let admin: { authorization: string }

  beforeEach(async () => {
    ;({ app, admin } = await createCatalogFixture())
  })

  it('[T2.1] POST /devices returns 400 Bad Request when required fields are missing', async () => {
    const invalidPayload = {
      id: '849 201 394',
      // missing clientCompanyId, hostname, osName, osVersion, publicKeyEd25519
    }

    const response = await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices',
      payload: invalidPayload,
    })

    expect(response.statusCode).toBe(400)
    const json = JSON.parse(response.body)
    expect(json.error).toContain('Missing required fields')
  })

  it('[T2.2] POST /devices returns 400 Bad Request when machine ID is malformed', async () => {
    const payload = {
      id: 'invalid-id-not-9-digits',
      clientCompanyId: 'comp-1',
      hostname: 'DESKTOP-BAD',
      osName: 'Windows 11',
      osVersion: '23H2',
      publicKeyEd25519: 'key-123',
    }

    const response = await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices',
      payload,
    })

    expect(response.statusCode).toBe(400)
    const json = JSON.parse(response.body)
    expect(json.error).toContain('9-digit identifier')
  })

  it('[T2.3] POST /devices returns 409 Conflict when registering duplicate machine ID', async () => {
    const payload = {
      id: '849 201 394',
      clientCompanyId: 'comp-1',
      hostname: 'DESKTOP-FIRST',
      osName: 'Windows 11',
      osVersion: '23H2',
      publicKeyEd25519: 'key-123',
    }

    // First registration succeeds
    const resp1 = await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices',
      payload,
    })
    expect(resp1.statusCode).toBe(201)

    // Second registration with same ID fails with 409 Conflict
    const resp2 = await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices',
      payload: { ...payload, hostname: 'DESKTOP-DUPLICATE' },
    })
    expect(resp2.statusCode).toBe(409)
    const json = JSON.parse(resp2.body)
    expect(json.error).toContain('already exists')
  })

  it('[T2.4] GET /devices/:id returns 404 Not Found for non-existent machine ID', async () => {
    const response = await app.inject({
      headers: admin,
      method: 'GET',
      url: '/api/v1/devices/999 999 999',
    })

    expect(response.statusCode).toBe(404)
    const json = JSON.parse(response.body)
    expect(json.error).toContain('not found')
  })

  it('[T2.5] POST /devices/:id/heartbeat returns 404 Not Found for non-existent machine ID', async () => {
    const response = await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices/999 999 999/heartbeat',
    })

    expect(response.statusCode).toBe(404)
    const json = JSON.parse(response.body)
    expect(json.error).toContain('not found')
  })
})

describe('Machine Catalog API — Multi-Tenant Isolation & Status (Tier 3)', () => {
  let app: FastifyInstance
  let admin: { authorization: string }

  beforeEach(async () => {
    ;({ app, admin } = await createCatalogFixture())

    // Populate multiple machines across 2 companies
    await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices',
      payload: {
        id: '111 222 333',
        clientCompanyId: 'company-alpha',
        hostname: 'ALPHA-PC-1',
        osName: 'Windows 11',
        osVersion: '23H2',
        publicKeyEd25519: 'key-alpha-1',
      },
    })

    await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices',
      payload: {
        id: '111 222 444',
        clientCompanyId: 'company-alpha',
        hostname: 'ALPHA-PC-2',
        osName: 'Windows 10',
        osVersion: '22H2',
        publicKeyEd25519: 'key-alpha-2',
      },
    })

    await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices',
      payload: {
        id: '888 777 666',
        clientCompanyId: 'company-beta',
        hostname: 'BETA-PC-1',
        osName: 'Linux Ubuntu',
        osVersion: '24.04',
        publicKeyEd25519: 'key-beta-1',
      },
    })

    // Set ALPHA-PC-1 online via heartbeat
    await app.inject({
      headers: admin,
      method: 'POST',
      url: '/api/v1/devices/111 222 333/heartbeat',
    })
  })

  it('[T3.1] filters machines strictly by clientCompanyId (Multi-Tenant Isolation)', async () => {
    const response = await app.inject({
      headers: admin,
      method: 'GET',
      url: '/api/v1/devices?clientCompanyId=company-alpha',
    })

    expect(response.statusCode).toBe(200)
    const devices = JSON.parse(response.body)
    expect(devices.length).toBe(2)
    expect(devices.every((d: any) => d.clientCompanyId === 'company-alpha')).toBe(true)
    expect(devices.some((d: any) => d.id === '888 777 666')).toBe(false)
  })

  it('[T3.2] filters machines strictly by isOnline presence status', async () => {
    const onlineResp = await app.inject({
      headers: admin,
      method: 'GET',
      url: '/api/v1/devices?isOnline=true',
    })

    expect(onlineResp.statusCode).toBe(200)
    const onlineDevices = JSON.parse(onlineResp.body)
    expect(onlineDevices.length).toBe(1)
    expect(onlineDevices[0].id).toBe('111 222 333')

    const offlineResp = await app.inject({
      headers: admin,
      method: 'GET',
      url: '/api/v1/devices?isOnline=false',
    })

    expect(offlineResp.statusCode).toBe(200)
    const offlineDevices = JSON.parse(offlineResp.body)
    expect(offlineDevices.length).toBe(2)
  })

  it('[T3.3] expires online status when lastSeenAt exceeds the presence TTL', async () => {
    const prisma = createMockPrisma()
    await prisma.user.upsert({
      where: { id: 'catalog-admin' }, update: {},
      create: { id: 'catalog-admin', email: 'catalog-admin@example.invalid', name: 'Catalog Admin', role: 'ADMIN', isActive: true, passwordHash: 'test-only' },
    })
    await prisma.device.create({
      data: {
        id: '555 666 777',
        clientCompanyId: 'company-alpha',
        hostname: 'STALE-PC',
        osName: 'Windows 11',
        osVersion: '24H2',
        publicKeyEd25519: 'key-stale',
        isOnline: true,
        lastSeenAt: new Date(Date.now() - 10 * 60 * 1000),
      },
    })
    const server = buildServer({ prisma, logger: false })
    await server.ready()
    const token = { authorization: 'Bearer ' + server.jwt.sign({ sub: 'catalog-admin' }, { expiresIn: '15m' }) }
    const detail = await server.inject({ headers: token, method: 'GET', url: '/api/v1/devices/555 666 777' })
    expect(detail.statusCode).toBe(200)
    expect(detail.json().isOnline).toBe(false)
    const online = await server.inject({ headers: token, method: 'GET', url: '/api/v1/devices?isOnline=true' })
    expect(online.json()).toHaveLength(0)
    await server.close()
  })
})
