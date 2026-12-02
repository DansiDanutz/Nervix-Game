-- W4: the traveller's journal. One row per (user, landmark) the user has found.
--   landmark_id  an id from shared/contracts/landmarks.json. The server checks the id against
--                that list (src/journal.mjs); the CHECK here only bounds its shape, so a new
--                contract version needs no migration.
--   found_at     when it was first found. A row is written once and never updated.
-- Only the session user writes their own rows (POST /me/journal). The journal is a keepsake: the
-- server does not know whether the player stood at the landmark, so no reward, counter or
-- entitlement may ever be read from this table.
BEGIN;
CREATE TABLE IF NOT EXISTS journal_entries (
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  landmark_id text NOT NULL CHECK (landmark_id ~ '^[a-z][a-z0-9_-]{0,63}$'),
  found_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, landmark_id)
);
COMMIT;
