export const deviceSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    clientCompanyId: { type: 'string', nullable: true },
    hostname: { type: 'string' },
    osName: { type: 'string' },
    osVersion: { type: 'string' },
    publicKeyEd25519: { type: 'string' },
    targetFps: { type: 'number' },
    codec: { type: 'string' },
    scaleFilter: { type: 'string' },
    isOnline: { type: 'boolean' },
    lastSeenAt: { type: 'string', nullable: true },
    createdAt: { type: 'string' },
    updatedAt: { type: 'string' },
  },
} as const

export const errorSchema = {
  type: 'object',
  properties: {
    error: { type: 'string' },
    code: { type: 'string' },
    message: { type: 'string' },
    requestId: { type: 'string' },
    required: { type: 'string' },
  },
} as const

export const sessionSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    deviceId: { type: 'string' },
    operatorId: { type: 'string' },
    status: { type: 'string' },
    ipOrigin: { type: 'string' },
    ipTarget: { type: 'string' },
    startedAt: { type: 'string' },
    endedAt: { type: 'string', nullable: true },
    createdAt: { type: 'string' },
    updatedAt: { type: 'string' },
  },
} as const
