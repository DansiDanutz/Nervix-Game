-- M3 memberships (docs/architecture/world-platform.md section 4.1).
--
-- Applied before 023 (M2, not yet written) on every database built today; it
-- must not depend on, alter or conflict with anything 023 creates (avatar
-- specs). See the out-of-order note in README.md.
--
-- Prices: the membership_plans rows below are the plan's defaults. The
-- running server's plan config (src/membership-config.mjs, validated at
-- startup, env overrides) is the price authority: it upserts these rows before
-- the first checkout, and every order copies its price from the config, never
-- from the request.
BEGIN;

CREATE TABLE membership_plans (
  id            text PRIMARY KEY,                      -- 'creator','merchant','both'; Free has no row
  name          text NOT NULL,
  grants        text[] NOT NULL CHECK (cardinality(grants) > 0
                  AND grants <@ ARRAY['creator_membership','merchant_membership']::text[]),
  price_minor   integer NOT NULL CHECK (price_minor > 0),   -- US cents; USDC settles 1:1
  currency      text NOT NULL DEFAULT 'USDC',
  network       text NOT NULL DEFAULT 'polygon',
  period_days   integer NOT NULL DEFAULT 30 CHECK (period_days > 0),
  trial_days    integer NOT NULL DEFAULT 30 CHECK (trial_days >= 0),
  active        boolean NOT NULL DEFAULT true
);
INSERT INTO membership_plans (id, name, grants, price_minor) VALUES
  ('creator',  'Creator',  ARRAY['creator_membership'], 299),
  ('merchant', 'Merchant', ARRAY['merchant_membership'], 799),
  ('both',     'Both',     ARRAY['creator_membership','merchant_membership'], 999);

CREATE TABLE membership_orders (
  id            text PRIMARY KEY,
  buyer_id      text NOT NULL REFERENCES users(id),
  plan_id       text NOT NULL REFERENCES membership_plans(id),
  price_minor   integer NOT NULL CHECK (price_minor > 0),  -- copied from the plan at checkout
  currency      text NOT NULL,
  network       text NOT NULL,
  is_test       boolean NOT NULL,
  state         text NOT NULL DEFAULT 'pending'
                  CHECK (state IN ('pending','paid','refunded','expired')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX membership_orders_one_pending ON membership_orders (buyer_id) WHERE state = 'pending';
-- The NervixPay transaction that granted the order (set by the paid CAS). Only a
-- refund of this transaction revokes the order's entitlements; a refunded double
-- payment does not (section 4.1).
ALTER TABLE membership_orders ADD COLUMN paid_transaction_id text;

-- One registry for every NervixPay link the server created; the webhook resolves only through it.
CREATE TABLE world_payment_links (
  payment_link_id text PRIMARY KEY,
  subject_kind  text NOT NULL CHECK (subject_kind IN ('order','membership','campaign')),
  subject_id    text NOT NULL,
  expected_minor integer NOT NULL,
  currency      text NOT NULL,
  network       text NOT NULL,
  is_test       boolean NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (subject_kind, subject_id)
);

-- payment_events stays the dedupe table (event_id PK); it now covers non-goods subjects.
ALTER TABLE payment_events ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE payment_events
  ADD COLUMN payment_link_id text REFERENCES world_payment_links(payment_link_id),
  ADD COLUMN payload_hash text,
  ADD COLUMN signature_t bigint;

ALTER TABLE entitlements
  ADD COLUMN membership_order_id text REFERENCES membership_orders(id),
  ADD COLUMN starts_at   timestamptz,
  ADD COLUMN ends_at     timestamptz,
  ADD COLUMN revoked_at  timestamptz,
  ADD COLUMN source      text CHECK (source IN ('nervixpay','trial','demo','admin_grant')),
  ADD COLUMN is_test     boolean NOT NULL DEFAULT false,
  ADD COLUMN source_event_id text UNIQUE,
  ADD CONSTRAINT entitlements_membership_window CHECK (
    kind NOT IN ('creator_membership','merchant_membership')
    OR (starts_at IS NOT NULL AND ends_at > starts_at AND source IS NOT NULL));
-- One trial per user, kind and test flag: a demo or test trial (ignored in live mode, T8) never uses up the real one.
CREATE UNIQUE INDEX entitlements_one_trial ON entitlements (user_id, kind, is_test) WHERE source = 'trial';
-- The session preload (membershipRows, every authenticated request) reads revoked rows too, to report
-- 'revoked', so this index is not partial: a WHERE revoked_at IS NULL index could not serve it.
CREATE INDEX entitlements_user_kind_ends ON entitlements (user_id, kind, ends_at DESC);

-- Additions beyond the section 4.1 DDL (documented there):
-- POST /memberships/cancel ends a membership at its period end: the rows stay
-- active until ends_at and are only marked, so the display stops offering renewal.
ALTER TABLE entitlements ADD COLUMN cancelled_at timestamptz;
-- Public demo memberships (NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1) are 'demo' rows with
-- no order: at most one per user and kind (the route also allows one grant per user).
CREATE UNIQUE INDEX entitlements_one_public_demo ON entitlements (user_id, kind)
  WHERE source = 'demo' AND membership_order_id IS NULL;
-- A demo or test row is never a paid NervixPay grant.
ALTER TABLE entitlements ADD CONSTRAINT entitlements_demo_is_test CHECK (source IS DISTINCT FROM 'demo' OR is_test);

COMMIT;
