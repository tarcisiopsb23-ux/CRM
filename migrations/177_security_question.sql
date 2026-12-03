-- Migration 177: Add security question columns to dashboard_users (Bank A)
ALTER TABLE dashboard_users
  ADD COLUMN IF NOT EXISTS security_question TEXT,
  ADD COLUMN IF NOT EXISTS security_answer_hash TEXT;
