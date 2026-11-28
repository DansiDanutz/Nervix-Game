-- H1: wrong sign-in code tries are counted server-side. The try that reaches
-- MAX_CODE_ATTEMPTS (server/src/auth.mjs) sets consumed_at, burning the code.
BEGIN;

ALTER TABLE verification_codes ADD COLUMN IF NOT EXISTS failed_attempts integer NOT NULL DEFAULT 0;

COMMIT;
