import { describe, it, expect } from 'vitest'
import {
  isConnectionState,
  isAppMode,
  isAccessPermission,
  isValidStreamConfig,
  isValidDeviceInfo,
  isValidSessionAuditPayload,
  type ConnectionState,
  type AppMode,
  type AccessPermission,
  type StreamConfig,
  type DeviceInfo,
  type SessionAuditPayload,
} from '../types.js'

describe('Domain Models & Type Guard Verification (Tier 1: Feature Coverage)', () => {
  it('[T1.1] validates all 8 explicit ConnectionState transitions per specification', () => {
    const states: ConnectionState[] = [
      'idle',
      'registering',
      'awaiting-consent',
      'connecting',
      'connected',
      'reconnecting',
      'ended',
      'error',
    ]

    for (const state of states) {
      expect(isConnectionState(state)).toBe(true)
    }
  })

  it('[T1.2] rejects invalid connection states or legacy implicit states', () => {
    expect(isConnectionState('active')).toBe(false)
    expect(isConnectionState('disconnected')).toBe(false)
    expect(isConnectionState('pending')).toBe(false)
    expect(isConnectionState(123)).toBe(false)
    expect(isConnectionState(null)).toBe(false)
    expect(isConnectionState(undefined)).toBe(false)
  })

  it('[T1.3] validates AppMode partitions (host vs operator)', () => {
    expect(isAppMode('host')).toBe(true)
    expect(isAppMode('operator')).toBe(true)
    expect(isAppMode('viewer')).toBe(false)
    expect(isAppMode('')).toBe(false)
  })

  it('[T1.4] validates AccessPermission partitions (view_only vs full_control)', () => {
    expect(isAccessPermission('view_only')).toBe(true)
    expect(isAccessPermission('full_control')).toBe(true)
    expect(isAccessPermission('admin')).toBe(false)
    expect(isAccessPermission('read_write')).toBe(false)
  })

  it('[T1.5] validates a well-formed StreamConfig payload', () => {
    const config: StreamConfig = {
      resolutionWidth: 1920,
      resolutionHeight: 1080,
      targetFps: 30,
      codec: 'h264',
      scaleFilter: 'bilinear',
    }
    expect(isValidStreamConfig(config)).toBe(true)
  })

  it('[T1.6] validates a well-formed DeviceInfo payload', () => {
    const device: DeviceInfo = {
      id: '849 201 394',
      alias: 'Estação Recepção',
      clientCompanyId: 'uuid-company-1',
      clientCompanyName: 'Acme Indústria',
      hostname: 'DESKTOP-REC01',
      os: 'windows',
      isOnline: true,
      lastSeenAt: '2026-11-10T20:30:00.000Z',
    }
    expect(isValidDeviceInfo(device)).toBe(true)
  })
})

describe('Boundary & Error Handling (Tier 2: Boundary & Corner Cases)', () => {
  it('[T2.1] strictly validates FPS boundary values (15, 30, 60 allowed; others rejected)', () => {
    const base = {
      resolutionWidth: 1920,
      resolutionHeight: 1080,
      codec: 'h264' as const,
      scaleFilter: 'bilinear' as const,
    }

    expect(isValidStreamConfig({ ...base, targetFps: 15 })).toBe(true)
    expect(isValidStreamConfig({ ...base, targetFps: 30 })).toBe(true)
    expect(isValidStreamConfig({ ...base, targetFps: 60 })).toBe(true)

    // Boundaries out-of-range
    expect(isValidStreamConfig({ ...base, targetFps: 0 })).toBe(false)
    expect(isValidStreamConfig({ ...base, targetFps: 14 })).toBe(false)
    expect(isValidStreamConfig({ ...base, targetFps: 45 })).toBe(false)
    expect(isValidStreamConfig({ ...base, targetFps: 120 })).toBe(false)
    expect(isValidStreamConfig({ ...base, targetFps: -30 })).toBe(false)
  })

  it('[T2.2] validates 9-digit machine ID format (with and without whitespace)', () => {
    const base = {
      alias: 'Caixa 01',
      clientCompanyId: 'comp-1',
      clientCompanyName: 'Loja Centro',
      hostname: 'POS-01',
      os: 'windows' as const,
      isOnline: true,
      lastSeenAt: '2026-11-10T20:00:00.000Z',
    }

    expect(isValidDeviceInfo({ ...base, id: '849 201 394' })).toBe(true)
    expect(isValidDeviceInfo({ ...base, id: '849201394' })).toBe(true)

    // Malformed IDs
    expect(isValidDeviceInfo({ ...base, id: '849 201' })).toBe(false)
    expect(isValidDeviceInfo({ ...base, id: '849 201 3940' })).toBe(false)
    expect(isValidDeviceInfo({ ...base, id: 'abc def ghi' })).toBe(false)
    expect(isValidDeviceInfo({ ...base, id: '' })).toBe(false)
  })

  it('[T2.3] rejects negative or zero resolution dimensions', () => {
    const base = {
      targetFps: 30 as const,
      codec: 'h264' as const,
      scaleFilter: 'bilinear' as const,
    }

    expect(isValidStreamConfig({ ...base, resolutionWidth: 0, resolutionHeight: 1080 })).toBe(false)
    expect(isValidStreamConfig({ ...base, resolutionWidth: 1920, resolutionHeight: -100 })).toBe(false)
    expect(isValidStreamConfig({ ...base, resolutionWidth: -1920, resolutionHeight: -1080 })).toBe(false)
  })

  it('[T2.4] validates ISO-8601 timestamps in SessionAuditPayload', () => {
    const base = {
      sessionId: 'sess-123',
      deviceId: '849 201 394',
      operatorId: 'op-456',
      eventType: 'connected' as const,
      ipOrigin: '192.168.1.10',
      ipTarget: '177.136.24.12',
    }

    expect(isValidSessionAuditPayload({ ...base, timestamp: '2026-11-10T20:30:00.000Z' })).toBe(true)
    expect(isValidSessionAuditPayload({ ...base, timestamp: '2026-11-10T20:30:00+03:00' })).toBe(true)
    expect(isValidSessionAuditPayload({ ...base, timestamp: 'invalid-date' })).toBe(false)
    expect(isValidSessionAuditPayload({ ...base, timestamp: '' })).toBe(false)
  })
})

describe('Pairwise Combinations & Integrity (Tier 3: Cross-Feature Combinations)', () => {
  it('[T3.1] validates orthogonal pairwise stream configuration matrix (3 codecs × 3 filters)', () => {
    const codecs: Array<'h264' | 'vp8' | 'vp9'> = ['h264', 'vp8', 'vp9']
    const filters: Array<'nearest' | 'bilinear' | 'bicubic'> = ['nearest', 'bilinear', 'bicubic']

    for (const codec of codecs) {
      for (const scaleFilter of filters) {
        const config: StreamConfig = {
          resolutionWidth: 1920,
          resolutionHeight: 1080,
          targetFps: 30,
          codec,
          scaleFilter,
        }
        expect(isValidStreamConfig(config)).toBe(true)
      }
    }
  })

  it('[T3.2] validates all 5 audit event types with contextual details payload', () => {
    const eventTypes: Array<'connected' | 'reconnected' | 'packet_loss' | 'consent_denied' | 'ended'> = [
      'connected',
      'reconnected',
      'packet_loss',
      'consent_denied',
      'ended',
    ]

    for (const eventType of eventTypes) {
      const payload: SessionAuditPayload = {
        sessionId: 'sess-test',
        deviceId: '849 201 394',
        operatorId: 'op-test',
        eventType,
        ipOrigin: '10.0.0.1',
        ipTarget: '10.0.0.2',
        timestamp: new Date().toISOString(),
        details: { eventType, lossRatio: 0.05, durationSec: 120 },
      }
      expect(isValidSessionAuditPayload(payload)).toBe(true)
    }
  })
})

describe('Adversarial & Security Verification (Tier 4: Adversarial Edge Cases)', () => {
  it('[T4.1] accepts Brazilian characters and special punctuation in device alias and hostname', () => {
    const device: DeviceInfo = {
      id: '849 201 394',
      alias: 'Seção de Cobrança — Estação Água & Ação!',
      clientCompanyId: 'comp-br',
      clientCompanyName: 'Comércio & Serviços São Paulo Ltda',
      hostname: 'DESKTOP-AÇÃO-01',
      os: 'windows',
      isOnline: false,
      lastSeenAt: '2026-11-10T19:00:00.000Z',
    }
    expect(isValidDeviceInfo(device)).toBe(true)
  })

  it('[T4.2] rejects null prototype objects and corrupted payload injections', () => {
    expect(isValidStreamConfig(null)).toBe(false)
    expect(isValidDeviceInfo(undefined)).toBe(false)
    expect(isValidSessionAuditPayload('not an object')).toBe(false)
    expect(isValidSessionAuditPayload({ details: 'not an object' })).toBe(false)
  })
})
