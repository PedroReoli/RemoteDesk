import type { Prisma } from '@remotedesk/database'

/** Caller holds users row lock. Count all attempts, including successful ones. */
export async function allowOperatorPasswordAttempt(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ attempts: number }>>`INSERT INTO operator_password_limits ("userId", attempts, "windowStart") VALUES (${userId}, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("userId") DO UPDATE SET attempts = CASE WHEN operator_password_limits."windowStart" <= CURRENT_TIMESTAMP - INTERVAL '1 minute' THEN 1 ELSE LEAST(operator_password_limits.attempts + 1, 6) END,
    "windowStart" = CASE WHEN operator_password_limits."windowStart" <= CURRENT_TIMESTAMP - INTERVAL '1 minute' THEN CURRENT_TIMESTAMP ELSE operator_password_limits."windowStart" END RETURNING attempts`
  return rows[0]?.attempts <= 5
}
