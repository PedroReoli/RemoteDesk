CREATE TABLE "agent_challenges" (
  "id" TEXT PRIMARY KEY,
  "deviceId" TEXT NOT NULL REFERENCES "agent_identities"("deviceId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "nonceHash" TEXT NOT NULL,
  "keyHash" TEXT NOT NULL,
  "pairedAt" TIMESTAMPTZ(6) NOT NULL,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  "consumedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "agent_challenges_deviceId_expiresAt_idx" ON "agent_challenges"("deviceId", "expiresAt");
