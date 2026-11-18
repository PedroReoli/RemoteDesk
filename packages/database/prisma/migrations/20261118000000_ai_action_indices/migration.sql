-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_actions_target_createdAt_idx" ON "ai_actions"("target", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ai_actions_target_action_createdAt_idx" ON "ai_actions"("target", "action", "createdAt");
