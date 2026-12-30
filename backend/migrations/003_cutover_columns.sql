-- Hid In — Direct PostgreSQL Cutover Columns (R2-01)
-- Ensures 1:1 zero-data-loss parity with all fields from legacy app_state JSONB.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS coins_updated_at BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ;

ALTER TABLE challenges
  ADD COLUMN IF NOT EXISTS challenger_username TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS opponent_username TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS winner_username TEXT;
