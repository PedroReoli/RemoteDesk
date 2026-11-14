CREATE TABLE "session_requests" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "deviceId" TEXT NOT NULL REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "operatorId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "scope" TEXT NOT NULL CHECK ("scope" IN ('VIEW', 'CONTROL')),
  "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING', 'APPROVED', 'DENIED', 'REVOKED')),
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  "decidedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "session_requests_deviceId_status_expiresAt_idx" ON "session_requests"("deviceId", "status", "expiresAt");
CREATE INDEX "session_requests_operatorId_createdAt_idx" ON "session_requests"("operatorId", "createdAt");
