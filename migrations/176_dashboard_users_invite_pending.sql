-- Migration 176: Add invite_pending to dashboard_users
-- Tracks whether a user has been invited but hasn't logged in yet.
-- Automatically cleared when last_seen_at is updated (first login).

ALTER TABLE dashboard_users
  ADD COLUMN IF NOT EXISTS invite_pending BOOLEAN NOT NULL DEFAULT false;

-- Function: clear invite_pending when last_seen_at is updated
CREATE OR REPLACE FUNCTION clear_invite_pending_on_seen()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.last_seen_at IS DISTINCT FROM OLD.last_seen_at
     AND NEW.last_seen_at IS NOT NULL THEN
    NEW.invite_pending := false;
  END IF;
  RETURN NEW;
END;
$$;

-- Trigger: attach function to dashboard_users (idempotent via DROP IF EXISTS)
DROP TRIGGER IF EXISTS trg_clear_invite_pending ON dashboard_users;

CREATE TRIGGER trg_clear_invite_pending
  BEFORE UPDATE ON dashboard_users
  FOR EACH ROW
  EXECUTE FUNCTION clear_invite_pending_on_seen();
