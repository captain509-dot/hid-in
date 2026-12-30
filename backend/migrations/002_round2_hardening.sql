-- Hid In — Round 2 Hardening Migration (R2-01, R2-08, R2-12, R2-23)

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS contact_normalized TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_daily_bonus_utc TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_study_bonus_utc TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS streak_saved_date DATE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_contact_normalized_unique
  ON users (contact_normalized) WHERE contact_normalized <> '';

ALTER TABLE challenges
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS lesson_failed_attempts (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL,
  failed_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family ON refresh_tokens (family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_completed_lessons_user_date ON completed_lessons (user_id, local_date);
CREATE INDEX IF NOT EXISTS idx_challenges_participants ON challenges (challenger_id, opponent_id);
CREATE INDEX IF NOT EXISTS idx_submitted_responses_q_status ON submitted_responses (question_id, status);
CREATE INDEX IF NOT EXISTS idx_abuse_reports_target ON abuse_reports (target_type, target_id);
