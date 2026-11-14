CREATE TABLE "transport_nonces" (
  "nonceHash" TEXT NOT NULL PRIMARY KEY,
  "requestId" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  "consumedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "transport_nonces_expiresAt_idx" ON "transport_nonces"("expiresAt");
