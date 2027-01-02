-- Hid In — Drop Legacy app_state JSONB Table (R3-08)
-- Guarded by 003_migrated_app_state_v1 so legacy PII is only dropped after cutover completes.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '003_migrated_app_state_v1') THEN
    DROP TABLE IF EXISTS app_state;
  END IF;
END $$;
