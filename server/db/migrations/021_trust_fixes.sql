-- M1 platform safety baseline (number 020 is reserved for B5).
--   campaigns.owner_id  the merchant owner who booked the campaign; the composite
--                       FK (merchant_id, owner_id) -> merchants (id, owner_id)
--                       (unique since 017) keeps it equal to the merchant's owner.
--   merchants.agent_config  per-merchant assistant config (name, tone, languages,
--                       allowed_actions); NULL = the frozen default. Written only
--                       by PATCH /merchants/:id/agent for that merchant.
BEGIN;

ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS owner_id text;
UPDATE campaigns c SET owner_id = m.owner_id FROM merchants m WHERE m.id = c.merchant_id AND c.owner_id IS NULL;
ALTER TABLE campaigns ALTER COLUMN owner_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'campaigns_merchant_owner_fkey') THEN
    ALTER TABLE campaigns ADD CONSTRAINT campaigns_merchant_owner_fkey
      FOREIGN KEY (merchant_id, owner_id) REFERENCES merchants (id, owner_id) ON UPDATE CASCADE ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE merchants ADD COLUMN IF NOT EXISTS agent_config jsonb;

COMMIT;
