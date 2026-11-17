-- Additive support flow: no existing rows are removed or reassigned.
ALTER TABLE "devices" ALTER COLUMN "clientCompanyId" DROP NOT NULL;
ALTER TABLE "devices" ADD COLUMN "selfManaged" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "support_codes" (
  "id" TEXT PRIMARY KEY,
  "deviceId" TEXT NOT NULL REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "mode" TEXT NOT NULL CHECK ("mode" IN ('ONCE', 'RECURRING')),
  "scope" TEXT NOT NULL CHECK ("scope" IN ('VIEW', 'CONTROL')),
  "expiresAt" TIMESTAMPTZ(6),
  "consumedAt" TIMESTAMPTZ(6),
  "operatorId" TEXT REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "operatorKey" TEXT,
  "revokedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_code_lifetime" CHECK ("mode" <> 'ONCE' OR "expiresAt" IS NOT NULL),
  CONSTRAINT "support_code_binding" CHECK (("consumedAt" IS NULL AND "operatorId" IS NULL AND "operatorKey" IS NULL) OR ("consumedAt" IS NOT NULL AND "operatorId" IS NOT NULL AND "operatorKey" IS NOT NULL))
);
CREATE INDEX "support_codes_deviceId_revokedAt_idx" ON "support_codes"("deviceId", "revokedAt");
CREATE INDEX "support_codes_operatorId_revokedAt_idx" ON "support_codes"("operatorId", "revokedAt");
ALTER TABLE "session_requests" ADD COLUMN "supportCodeId" TEXT REFERENCES "support_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "session_requests_supportCodeId_idx" ON "session_requests"("supportCodeId");
