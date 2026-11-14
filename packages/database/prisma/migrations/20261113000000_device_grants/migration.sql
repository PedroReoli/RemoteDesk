CREATE TABLE "device_grants" (
  "deviceId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "grantedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMPTZ(6),
  CONSTRAINT "device_grants_pkey" PRIMARY KEY ("deviceId", "userId", "scope"),
  CONSTRAINT "device_grants_scope_check" CHECK ("scope" IN ('VIEW', 'CONTROL')),
  CONSTRAINT "device_grants_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "device_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "device_grants_userId_revokedAt_idx" ON "device_grants"("userId", "revokedAt");
