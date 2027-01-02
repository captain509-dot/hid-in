-- Hid In — Deferred Community Submission Rewards (R3-09)
-- Defers XP/Coin grant on submitted_responses until a moderator approves the submission.

ALTER TABLE submitted_responses
  ADD COLUMN IF NOT EXISTS reward_granted BOOLEAN NOT NULL DEFAULT FALSE;
