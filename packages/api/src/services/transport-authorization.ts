import type { Prisma, PrismaClient } from '@remotedesk/database'
import { isAgentValid, type AgentClaims } from '../plugins/agent-identity.js'
import { sessionAccess } from './support-access.js'

/** These claims MUST come from separately verified JWTs, never from client payloads. */
export interface TransportBinding {
  requestId: string
  operator: { sub: string; exp: number }
  agent: AgentClaims
  scope: 'VIEW' | 'CONTROL'
}

/** Prerequisite check only: it does not prove a local human prompt or open a transport. */
export async function checkTransportPrerequisites(db: PrismaClient, binding: TransportBinding): Promise<boolean> {
  return db.$transaction(tx => checkTransportPrerequisitesInTransaction(tx, binding))
}

export async function checkTransportPrerequisitesInTransaction(tx: Prisma.TransactionClient, binding: TransportBinding): Promise<boolean> {
  if (!binding.requestId || !binding.operator.sub || !Number.isFinite(binding.operator.exp) || binding.operator.exp * 1000 <= Date.now() || binding.agent.kind !== 'agent' || !binding.agent.sub || (binding.scope !== 'VIEW' && binding.scope !== 'CONTROL')) return false
    // Same lock order used by request creation/decision: device, operator, grant.
    await tx.$queryRaw`SELECT id FROM devices WHERE id = ${binding.agent.sub} FOR UPDATE`
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${binding.operator.sub} FOR UPDATE`
    await tx.$queryRaw`SELECT "deviceId" FROM device_grants WHERE "deviceId" = ${binding.agent.sub} AND "userId" = ${binding.operator.sub} AND scope = ${binding.scope} FOR UPDATE`
    const [request, operator, grant, agentValid] = await Promise.all([
      tx.sessionRequest.findUnique({ where: { id: binding.requestId } }),
      tx.user.findUnique({ where: { id: binding.operator.sub } }),
      tx.deviceGrant.findUnique({ where: { deviceId_userId_scope: { deviceId: binding.agent.sub, userId: binding.operator.sub, scope: binding.scope } } }),
      isAgentValid(tx, binding.agent),
    ])
    const access = request?.supportCodeId ? await sessionAccess(tx, request) : Boolean(grant && !grant.revokedAt)
    return Boolean(binding.operator.exp * 1000 > Date.now() && agentValid && operator?.isActive && !operator.deletedAt && (operator.role === 'ADMIN' || operator.role === 'OPERATOR') && access && request && request.deviceId === binding.agent.sub && request.operatorId === binding.operator.sub && request.scope === binding.scope && request.status === 'APPROVED' && request.expiresAt > new Date())
}

/** Fail-closed polling primitive for a future transport; no network channel is created here. */
export async function startTransportMonitor(
  check: () => Promise<boolean>, close: () => void,
  options: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<{ ready: boolean; stop: () => void }> {
  const intervalMs = Math.max(10, Math.min(options.intervalMs ?? 1000, 1000))
  const timeoutMs = Math.max(10, Math.min(options.timeoutMs ?? 2000, 2000))
  let stopped = false
  let closed = false
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined
  // Keep an in-flight deadline alive so stopping while the database hangs cannot strand the poll forever.
  const stop = () => { stopped = true; if (pollTimer) clearTimeout(pollTimer) }
  const fail = () => { if (closed || stopped) return; closed = true; stop(); close() }
  const checkWithDeadline = async () => {
    try {
      const timed = new Promise<boolean>(resolve => { deadlineTimer = setTimeout(() => resolve(false), timeoutMs) })
      return await Promise.race([Promise.resolve().then(check), timed])
    } catch { return false } finally { if (deadlineTimer) clearTimeout(deadlineTimer); deadlineTimer = undefined }
  }
  const ready = await checkWithDeadline()
  if (!ready) { fail(); return { ready: false, stop } }
  const tick = async () => {
    if (stopped) return
    if (!(await checkWithDeadline())) { fail(); return }
    if (!stopped) pollTimer = setTimeout(() => void tick(), intervalMs)
  }
  if (!stopped) pollTimer = setTimeout(() => void tick(), intervalMs)
  return { ready: true, stop }
}
