-- M4 Deed flow (and the merchant-status part of M3), world-platform.md section 4:
-- merchant status, plot holds, the house slug and stage, and the street plots
-- reconciled to shared/contracts/house-plots.json.
--
-- Applied after 026 (M14-lite Business Passport) on every database built
-- today: nothing here depends on, alters or conflicts with business_passports
-- or passport_checks. See the out-of-order note in README.md.
--
-- Single sources of truth are kept:
--   * merchants.status is GENERATED from suspended and verified_at (015), the
--     columns every authority check already reads, so it can never drift;
--   * properties.stage and properties.published are tied by a CHECK and a
--     trigger, so writers that only know `published` (seeds, fixtures) stay
--     consistent: published <=> stage 'open'.
-- No merchant_verifications table: the Business Passport (026) records every
-- verification check (passport_checks) and decision (audit_events).
-- Re-runnable: every step is guarded.
BEGIN;

-- Merchant status, derived.
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS status text GENERATED ALWAYS AS (
  CASE WHEN suspended THEN 'suspended' WHEN verified_at IS NOT NULL THEN 'verified' ELSE 'pending' END
) STORED;

-- How the merchant record came to exist: 'membership' = created by a merchant membership grant.
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS created_via text NOT NULL DEFAULT 'legacy';
ALTER TABLE merchants ALTER COLUMN created_via SET DEFAULT 'provision';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'merchants_created_via_check') THEN
    ALTER TABLE merchants ADD CONSTRAINT merchants_created_via_check CHECK (created_via IN ('legacy', 'provision', 'membership'));
  END IF;
END $$;

-- Street plots from the house-plots contract (v1, frozen). Only these can be held.
-- server/test/deed-migration.integration.test.mjs keeps this list equal to the contract.
ALTER TABLE plots ADD COLUMN IF NOT EXISTS street boolean NOT NULL DEFAULT false;
INSERT INTO plots (id, district, template, sort_order)
SELECT id, 'merchant-quarter', 'merchant_house', 900
  FROM unnest(ARRAY['slot-12', 'slot-13', 'slot-14', 'slot-15', 'slot-16', 'slot-17', 'slot-18']) AS id
ON CONFLICT (id) DO NOTHING;
UPDATE plots SET street = (id = ANY (ARRAY['slot-12', 'slot-13', 'slot-14', 'slot-15', 'slot-16', 'slot-17', 'slot-18']));

-- House stage and publication.
ALTER TABLE properties ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'construction';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS published_at timestamptz;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS published_by text REFERENCES users(id);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS slug text;
UPDATE properties SET stage = CASE WHEN published THEN 'open' ELSE 'construction' END;
UPDATE properties SET published_at = created_at WHERE published AND published_at IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'properties_stage_check') THEN
    ALTER TABLE properties ADD CONSTRAINT properties_stage_check CHECK (stage IN ('construction', 'open', 'closed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'properties_stage_published') THEN
    ALTER TABLE properties ADD CONSTRAINT properties_stage_published CHECK ((stage = 'open') = published);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'properties_slug_check') THEN
    ALTER TABLE properties ADD CONSTRAINT properties_slug_check CHECK (slug IS NULL OR slug ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$');
  END IF;
END $$;

-- Writers that set only `published` keep the stage consistent; writers that set only `stage` keep `published`.
CREATE OR REPLACE FUNCTION properties_sync_stage() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.stage := CASE WHEN NEW.published THEN 'open' WHEN NEW.stage = 'open' THEN 'construction' ELSE NEW.stage END;
  ELSIF NEW.published IS DISTINCT FROM OLD.published AND NEW.stage IS NOT DISTINCT FROM OLD.stage THEN
    NEW.stage := CASE WHEN NEW.published THEN 'open' WHEN OLD.stage = 'open' THEN 'closed' ELSE OLD.stage END;
  ELSIF NEW.stage IS DISTINCT FROM OLD.stage AND NEW.published IS NOT DISTINCT FROM OLD.published THEN
    NEW.published := NEW.stage = 'open';
  END IF;
  IF NEW.stage = 'open' AND NEW.published_at IS NULL THEN
    NEW.published_at := now();
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS properties_sync_stage ON properties;
CREATE TRIGGER properties_sync_stage BEFORE INSERT OR UPDATE ON properties
  FOR EACH ROW EXECUTE FUNCTION properties_sync_stage();

-- Slugs for existing houses: from the merchant name (else the property id), made unique with -2, -3...
DO $$
DECLARE r record; base text; candidate text; n integer;
BEGIN
  FOR r IN SELECT p.id, m.name FROM properties p LEFT JOIN merchants m ON m.id = p.merchant_id WHERE p.slug IS NULL ORDER BY p.id LOOP
    base := trim(BOTH '-' FROM regexp_replace(lower(coalesce(r.name, r.id)), '[^a-z0-9]+', '-', 'g'));
    base := trim(BOTH '-' FROM left(base, 40));
    IF length(base) < 3 THEN base := 'shop-' || coalesce(nullif(base, ''), 'x'); END IF;
    candidate := base;
    n := 1;
    WHILE EXISTS (SELECT 1 FROM properties WHERE slug = candidate) LOOP
      n := n + 1;
      candidate := base || '-' || n;
    END LOOP;
    UPDATE properties SET slug = candidate WHERE id = r.id;
  END LOOP;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS properties_slug_key ON properties (slug);

-- Plot holds: one per plot and one per user; the hold's house is the user's construction site.
CREATE TABLE IF NOT EXISTS plot_holds (
  plot_id      text PRIMARY KEY REFERENCES plots(id),
  user_id      text NOT NULL REFERENCES users(id),
  merchant_id  text NOT NULL,
  property_id  text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  expires_at   timestamptz NOT NULL,
  -- How long this holder must wait to hold this plot again once the hold ends (config at hold time).
  cooldown_ms  bigint NOT NULL DEFAULT 0 CHECK (cooldown_ms >= 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (merchant_id, user_id) REFERENCES merchants (id, owner_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS plot_holds_one_per_user ON plot_holds (user_id);
CREATE UNIQUE INDEX IF NOT EXISTS plot_holds_one_per_property ON plot_holds (property_id);
CREATE INDEX IF NOT EXISTS plot_holds_expires_idx ON plot_holds (expires_at);

-- A released or expired hold puts that plot on cooldown for that member only, so
-- release + hold (or a hold right after expiry) cannot renew the window for ever.
CREATE TABLE IF NOT EXISTS plot_hold_cooldowns (
  plot_id  text NOT NULL REFERENCES plots(id),
  user_id  text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  until    timestamptz NOT NULL,
  PRIMARY KEY (plot_id, user_id)
);

COMMIT;
