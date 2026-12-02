import type { Prisma } from '@remotedesk/database'

export const transportCloseReasons = ['authorization_lost', 'idle_timeout', 'peer_disconnected', 'protocol_error', 'relay_shutdown'] as const
export const nativeActions = ['native:media_started', 'native:input_enabled', 'native:input_disabled', 'native:media_stopped', 'native:media_aborted'] as const
const requestActions = ['session_request:create', 'session_request:approved', 'session_request:denied', 'session_request:revoked', 'transport:opened', 'transport:handshake', 'transport:closed', ...nativeActions]

export async function readRequestAudit(db: Prisma.TransactionClient, requestId: string, deviceId: string) {
  const events = await db.aiAction.findMany({
    where: { target: deviceId, action: { in: requestActions }, payload: { path: ['requestId'], equals: requestId } },
    select: { id: true, actor: true, action: true, payload: true, createdAt: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 100,
  })
  return events.reverse().map(({ payload, ...event }) => {
    const reason = event.action === 'transport:closed' && payload && typeof payload === 'object' && !Array.isArray(payload) ? payload.reason : undefined
    return typeof reason === 'string' && transportCloseReasons.includes(reason as typeof transportCloseReasons[number]) ? { ...event, reason } : event
  })
}
