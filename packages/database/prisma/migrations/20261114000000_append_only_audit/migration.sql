CREATE OR REPLACE FUNCTION remotedesk_reject_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'RemoteDesk audit records are append-only'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER ai_actions_append_only
BEFORE UPDATE OR DELETE ON "ai_actions"
FOR EACH ROW
EXECUTE FUNCTION remotedesk_reject_audit_mutation();

COMMENT ON TRIGGER ai_actions_append_only ON "ai_actions" IS
  'Rejects mutation and deletion of the active RemoteDesk audit trail.';
