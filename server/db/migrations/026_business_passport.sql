-- M14-lite Business Passport (docs/architecture/world-platform.md section 7A).
--
-- A house opens only with an `approved` passport. Every part is checked by the
-- server (src/passport-checks.mjs); the client can assert none of them, and
-- only an admin moves `ready` to `approved` or `rejected`.
--
-- Applied before 025 (M3/M4 merchant onboarding, not yet written) on every
-- database built today: it must not depend on, alter or conflict with anything
-- 025 creates (merchants.status, merchant_verifications, plot_holds, the house
-- slug and stage). Approval writes merchants.verified_at (015), which exists
-- today. See the out-of-order note in README.md.
--
-- Beyond the plan's DDL: offer_checked_at (the offer part's verdict, so a
-- listing that later goes inactive or free shows as failed), last_checked_at
-- (drives the re-check job), verified_by_passport (approval verified the
-- merchant, so revocation unverifies it; a merchant an admin verified before
-- keeps that) and consistency checks on decided rows.
BEGIN;

CREATE TABLE business_passports (
  merchant_id           text PRIMARY KEY,
  owner_id              text NOT NULL,
  nervixpay_merchant_id text,                        -- unique among approved passports (index below)
  nervixpay_checked_at  timestamptz,                 -- set only when the server's lookup confirmed the account
  website_origin        text,                        -- normalised https://<host>, no path, default port only
  website_token         text NOT NULL CHECK (website_token ~ '^[0-9a-f]{32,64}$'),
  website_method        text CHECK (website_method IN ('dns_txt', 'meta_tag')),
  website_verified_at   timestamptz,
  offer_listing_id      text,
  offer_checked_at      timestamptz,
  status                text NOT NULL DEFAULT 'incomplete'
                          CHECK (status IN ('incomplete', 'ready', 'approved', 'rejected', 'revoked')),
  decided_by            text,
  decided_at            timestamptz,
  reject_reason         text CHECK (reject_reason IS NULL OR length(reject_reason) BETWEEN 1 AND 500),
  rejected_version      text,                        -- the part inputs' version that was rejected (passportVersion)
  revoke_cause          text CHECK (revoke_cause IN ('owner_edit', 'check_failed', 'offer_withdrawn', 'suspension')),
  last_checked_at       timestamptz,
  verified_by_passport  boolean NOT NULL DEFAULT false, -- approval set merchants.verified_at; revocation clears it
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (merchant_id, owner_id) REFERENCES merchants (id, owner_id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT business_passports_website_verified CHECK (
    website_verified_at IS NULL OR (website_origin IS NOT NULL AND website_method IS NOT NULL)),
  CONSTRAINT business_passports_approved_decided CHECK (
    status <> 'approved' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT business_passports_revoked_cause CHECK ((status = 'revoked') = (revoke_cause IS NOT NULL)),
  CONSTRAINT business_passports_rejected_reason CHECK (
    status <> 'rejected' OR (decided_by IS NOT NULL AND reject_reason IS NOT NULL))
);
CREATE INDEX business_passports_status_idx ON business_passports (status, updated_at);
-- One NervixPay account per approved passport. Only an approved passport holds
-- the account: the lookup proves existence, not control (T27), so an unproven
-- claim must never lock the real owner out. Revoking releases it.
CREATE UNIQUE INDEX business_passports_nervixpay_approved_key
  ON business_passports (nervixpay_merchant_id) WHERE status = 'approved';
CREATE INDEX business_passports_nervixpay_idx ON business_passports (nervixpay_merchant_id);

CREATE TABLE passport_checks (
  id           bigserial PRIMARY KEY,
  merchant_id  text NOT NULL REFERENCES business_passports (merchant_id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('nervixpay', 'website', 'offer')),
  result       text NOT NULL CHECK (result IN ('pass', 'fail')),
  detail       jsonb,
  at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX passport_checks_merchant_at_idx ON passport_checks (merchant_id, at DESC);

COMMIT;
