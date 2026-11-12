import { describe, it, expect, beforeEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildServer } from '../server.js'
import { createMockPrisma } from './mockPrisma.js'

describe('Session Lifecycle & Structured Audit API — Feature Coverage (Tier 1)', () => {
  let app: FastifyInstance
  const testDeviceId = '849 201 394'

  beforeEach(async () => {
    const prisma = createMockPrisma()
    app = buildServer({ prisma, logger: false })
    await app.ready()

    // Enroll target device for session tests
    await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/devices',
      payload: {
        id: testDeviceId,
        clientCompanyId: 'comp-domus-1',
        hostname: 'HOST-RECEPTOR',
        osName: 'Windows 11',
        osVersion: '23H2',
        publicKeyEd25519: 'ed25519-public-key',
      },
    })
  })

  it('[T1.1] POST /sessions initializes an active session and records initial CONNECTED event', async () => {
    const payload = {
      deviceId: testDeviceId,
      operatorId: 'operator-pedro-1',
      ipOrigin: '192.168.1.100',
      ipTarget: '177.136.24.12',
    }

    const response = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions',
      payload,
    })

    expect(response.statusCode).toBe(201)
    const session = JSON.parse(response.body)
    expect(session.id).toBeDefined()
    expect(session.deviceId).toBe(testDeviceId)
    expect(session.operatorId).toBe('operator-pedro-1')
    expect(session.status).toBe('ACTIVE')
    expect(session.startedAt).toBeDefined()
    expect(session.endedAt).toBeNull()

    // Verify initial CONNECTED audit event was automatically recorded
    const auditResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'GET',
      url: `/api/v1/sessions/${session.id}/audit`,
    })
    expect(auditResp.statusCode).toBe(200)
    const audit = JSON.parse(auditResp.body)
    expect(audit.events.length).toBe(1)
    expect(audit.events[0].eventType).toBe('CONNECTED')
  })

  it('[T1.2] POST /sessions/audit appends an immutable event to the session ledger (201 Created)', async () => {
    // Initialize session
    const startResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions',
      payload: {
        deviceId: testDeviceId,
        operatorId: 'operator-1',
        ipOrigin: '10.0.0.1',
        ipTarget: '10.0.0.2',
      },
    })
    const session = JSON.parse(startResp.body)

    const auditEvent = {
      sessionId: session.id,
      deviceId: testDeviceId,
      operatorId: 'operator-1',
      eventType: 'PACKET_LOSS',
      ipOrigin: '10.0.0.1',
      ipTarget: '10.0.0.2',
      timestamp: new Date().toISOString(),
      details: { lossPercent: 8.5, bitRateKbps: 1200 },
    }

    const response = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions/audit',
      payload: auditEvent,
    })

    expect(response.statusCode).toBe(201)
    const json = JSON.parse(response.body)
    expect(json.recorded).toBe(true)
    expect(json.eventId).toBeDefined()
    expect(json.timestamp).toBeDefined()
  })

  it('[T1.3] PATCH /sessions/:id/end closes the session and appends TERMINATED event', async () => {
    // Initialize session
    const startResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions',
      payload: {
        deviceId: testDeviceId,
        operatorId: 'operator-1',
        ipOrigin: '10.0.0.1',
        ipTarget: '10.0.0.2',
      },
    })
    const session = JSON.parse(startResp.body)

    const endResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'PATCH',
      url: `/api/v1/sessions/${session.id}/end`,
      payload: { reason: 'Chamado concluído pelo operador' },
    })

    expect(endResp.statusCode).toBe(200)
    const updated = JSON.parse(endResp.body)
    expect(updated.status).toBe('ENDED')
    expect(updated.endedAt).not.toBeNull()

    // Verify TERMINATED event was recorded
    const auditResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'GET',
      url: `/api/v1/sessions/${session.id}/audit`,
    })
    const audit = JSON.parse(auditResp.body)
    const lastEvent = audit.events[audit.events.length - 1]
    expect(lastEvent.eventType).toBe('TERMINATED')
  })

  it('[T1.4] GET /sessions/:id/audit returns complete session record with events array', async () => {
    const startResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions',
      payload: {
        deviceId: testDeviceId,
        operatorId: 'operator-1',
        ipOrigin: '10.0.0.1',
        ipTarget: '10.0.0.2',
      },
    })
    const session = JSON.parse(startResp.body)

    const auditResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'GET',
      url: `/api/v1/sessions/${session.id}/audit`,
    })

    expect(auditResp.statusCode).toBe(200)
    const audit = JSON.parse(auditResp.body)
    expect(audit.session.id).toBe(session.id)
    expect(Array.isArray(audit.events)).toBe(true)
  })
})

describe('Session Lifecycle & Structured Audit API — Boundary & Error Handling (Tier 2)', () => {
  let app: FastifyInstance

  beforeEach(async () => {
    const prisma = createMockPrisma()
    app = buildServer({ prisma, logger: false })
    await app.ready()
  })

  it('[T2.1] POST /sessions returns 400 Bad Request when parameters are missing', async () => {
    const response = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions',
      payload: { deviceId: '123' }, // missing operatorId, ipOrigin, ipTarget
    })

    expect(response.statusCode).toBe(400)
    const json = JSON.parse(response.body)
    expect(json.error).toContain('Missing required session parameters')
  })

  it('[T2.2] POST /sessions returns 404 Not Found when target device does not exist', async () => {
    const response = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions',
      payload: {
        deviceId: '000 000 000',
        operatorId: 'op-1',
        ipOrigin: '127.0.0.1',
        ipTarget: '127.0.0.1',
      },
    })

    expect(response.statusCode).toBe(404)
    const json = JSON.parse(response.body)
    expect(json.error).toContain('Target device')
  })

  it('[T2.3] POST /sessions/audit returns 404 Not Found for non-existent session', async () => {
    const response = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions/audit',
      payload: {
        sessionId: 'sess-non-existent',
        deviceId: '849 201 394',
        operatorId: 'op-1',
        eventType: 'PACKET_LOSS',
        ipOrigin: '10.0.0.1',
        ipTarget: '10.0.0.2',
      },
    })

    expect(response.statusCode).toBe(404)
    const json = JSON.parse(response.body)
    expect(json.error).toContain('Session sess-non-existent not found')
  })

  it('[T2.4] POST /sessions/audit returns 400 Bad Request when audit fields are missing', async () => {
    const response = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions/audit',
      payload: {
        sessionId: 'sess-1',
        // missing eventType, deviceId, operatorId, ipOrigin, ipTarget
      },
    })

    expect(response.statusCode).toBe(400)
    const json = JSON.parse(response.body)
    expect(json.error).toContain('Missing required audit event parameters')
  })

  it('[T2.5] PATCH /sessions/:id/end returns 400 Bad Request when session already ended', async () => {
    // Enroll device and session
    await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/devices',
      payload: {
        id: '111 222 333',
        clientCompanyId: 'comp-1',
        hostname: 'HOST',
        osName: 'Windows',
        osVersion: '11',
        publicKeyEd25519: 'pk',
      },
    })

    const startResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions',
      payload: {
        deviceId: '111 222 333',
        operatorId: 'op-1',
        ipOrigin: '1.1.1.1',
        ipTarget: '2.2.2.2',
      },
    })
    const session = JSON.parse(startResp.body)

    // First end succeeds
    await app.inject({
      headers: { 'x-test-role': 'OPERATOR' }, method: 'PATCH', url: `/api/v1/sessions/${session.id}/end` })

    // Second end returns 400 Bad Request
    const secondEnd = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' }, method: 'PATCH', url: `/api/v1/sessions/${session.id}/end` })
    expect(secondEnd.statusCode).toBe(400)
    const json = JSON.parse(secondEnd.body)
    expect(json.error).toContain('already ended')
  })

  it('[T2.6] GET /sessions/:id/audit returns 404 Not Found for non-existent session', async () => {
    const response = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'GET',
      url: '/api/v1/sessions/sess-missing/audit',
    })

    expect(response.statusCode).toBe(404)
  })
})

describe('Session Structured Audit Trail & Chronology (Tier 3 & Tier 4)', () => {
  let app: FastifyInstance
  const deviceId = '849 201 394'

  beforeEach(async () => {
    const prisma = createMockPrisma()
    app = buildServer({ prisma, logger: false })
    await app.ready()

    await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/devices',
      payload: {
        id: deviceId,
        clientCompanyId: 'comp-domus',
        hostname: 'DOMUS-PC',
        osName: 'Windows 11',
        osVersion: '23H2',
        publicKeyEd25519: 'ed25519-key',
      },
    })
  })

  it('[T4.1] Complete Real-World Scenario: session cycle with network degradation and full audit verification', async () => {
    // Step 1: Operator initiates session
    const startResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions',
      payload: {
        deviceId,
        operatorId: 'tecnico-lucas',
        ipOrigin: '189.40.10.22',
        ipTarget: '177.136.24.12',
      },
    })
    expect(startResp.statusCode).toBe(201)
    const session = JSON.parse(startResp.body)

    // Step 2: Network fluctuation emits PACKET_LOSS audit event
    await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions/audit',
      payload: {
        sessionId: session.id,
        deviceId,
        operatorId: 'tecnico-lucas',
        eventType: 'PACKET_LOSS',
        ipOrigin: '189.40.10.22',
        ipTarget: '177.136.24.12',
        timestamp: new Date().toISOString(),
        details: { lossRatio: 0.12, rttMs: 140 },
      },
    })

    // Step 3: Connection recovers and emits RECONNECTED audit event
    await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'POST',
      url: '/api/v1/sessions/audit',
      payload: {
        sessionId: session.id,
        deviceId,
        operatorId: 'tecnico-lucas',
        eventType: 'RECONNECTED',
        ipOrigin: '189.40.10.22',
        ipTarget: '177.136.24.12',
        timestamp: new Date().toISOString(),
        details: { resumeLatencyMs: 350 },
      },
    })

    // Step 4: Operator finishes remote assistance and closes session
    const endResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'PATCH',
      url: `/api/v1/sessions/${session.id}/end`,
      payload: { reason: 'Suporte finalizado com sucesso' },
    })
    expect(endResp.statusCode).toBe(200)

    // Step 5: LGPD / Forensic compliance check: Fetch full immutable audit ledger
    const auditResp = await app.inject({
      headers: { 'x-test-role': 'OPERATOR' },
      method: 'GET',
      url: `/api/v1/sessions/${session.id}/audit`,
    })
    expect(auditResp.statusCode).toBe(200)
    const auditData = JSON.parse(auditResp.body)

    expect(auditData.session.status).toBe('ENDED')
    expect(auditData.session.endedAt).not.toBeNull()

    // Events must be in chronological order: CONNECTED -> PACKET_LOSS -> RECONNECTED -> TERMINATED
    const eventTypes = auditData.events.map((e: any) => e.eventType)
    expect(eventTypes).toEqual(['CONNECTED', 'PACKET_LOSS', 'RECONNECTED', 'TERMINATED'])

    // Details preserved in append-only events
    expect(auditData.events[1].details.lossRatio).toBe(0.12)
    expect(auditData.events[2].details.resumeLatencyMs).toBe(350)
    expect(auditData.events[3].details.reason).toBe('Suporte finalizado com sucesso')
  })
})
