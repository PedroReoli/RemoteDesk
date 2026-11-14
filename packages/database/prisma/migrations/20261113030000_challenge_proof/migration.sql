ALTER TABLE "agent_challenges" ADD COLUMN "proofHash" TEXT;
CREATE UNIQUE INDEX "agent_challenges_proofHash_key" ON "agent_challenges"("proofHash");
CREATE INDEX "agent_challenges_expiresAt_idx" ON "agent_challenges"("expiresAt");
