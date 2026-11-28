/**
 * E2E-only Business Passport fixture (M14-lite): a merchant member who has
 * not been verified yet, the way a real pending merchant starts. Test data
 * only, applied by the E2E prepare after the slice fixtures (never by the
 * slice seeder, so no other suite's counts change).
 *
 * - usr_passport: a finished profile and a real merchant_membership trial row
 *   (is_test), so build access comes from the membership, not from
 *   NERVIX_WORLD_TEST_SUBSCRIBER;
 * - mer_passport: unverified, not suspended;
 * - prop_passport: an unpublished house on its own plot, bound to the merchant;
 * - bld_passport with one priced, described, active listing.
 */

export const PASSPORT_E2E = Object.freeze({
  user: "usr_passport",
  displayName: "Passport Starter",
  session: "sess_fixture_passport",
  merchant: "mer_passport",
  merchantName: "Passport Starter Shop",
  property: "prop_passport",
  plot: "slot-passport",
  builder: "bld_passport",
  listing: Object.freeze({ id: "off_passport_1", name: "Starter Lamp", description: "A hand-made lamp", priceMinor: 1200, currency: "EUR" }),
});

const F = PASSPORT_E2E;

async function applyUser(q) {
  await q(`INSERT INTO users (id, email, display_name, role, email_verified, profile_completed)
           VALUES ($1, $2, $3, 'player', true, true)
           ON CONFLICT (id) DO UPDATE SET display_name = excluded.display_name, email_verified = true, profile_completed = true`,
    [F.user, `${F.user}@fixture.nervix.invalid`, F.displayName]);
  await q(`INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '7 days')
           ON CONFLICT (id) DO UPDATE SET expires_at = excluded.expires_at`, [F.session, F.user]);
  // One trial per user and kind (024): refresh its window instead of adding another.
  const { rowCount } = await q(`UPDATE entitlements SET starts_at = now() - interval '1 day', ends_at = now() + interval '30 days', revoked_at = NULL
                                 WHERE user_id = $1 AND kind = 'merchant_membership' AND source = 'trial' AND is_test`, [F.user]);
  if (rowCount === 0) {
    await q(`INSERT INTO entitlements (user_id, kind, starts_at, ends_at, source, is_test)
             VALUES ($1, 'merchant_membership', now() - interval '1 day', now() + interval '30 days', 'trial', true)`, [F.user]);
  }
}

async function applyMerchant(q) {
  await q(`INSERT INTO merchants (id, owner_id, business_type, name, verified_at, suspended)
           VALUES ($1, $2, 'merchant', $3, NULL, false)
           ON CONFLICT (id) DO UPDATE SET owner_id = excluded.owner_id, name = excluded.name, verified_at = NULL, suspended = false`,
    [F.merchant, F.user, F.merchantName]);
  await q(`INSERT INTO plots (id, district, template, sort_order) VALUES ($1, 'merchant-quarter', 'merchant_house', 950)
           ON CONFLICT (id) DO NOTHING`, [F.plot]);
  await q(`INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published)
           VALUES ($1, $2, $3, $4, $4, 'merchant-quarter', 'merchant_house', $4, false)
           ON CONFLICT (id) DO UPDATE SET owner_id = excluded.owner_id, merchant_id = excluded.merchant_id, published = false`,
    [F.property, F.user, F.merchant, F.plot]);
}

async function applyCatalogue(q) {
  await q(`INSERT INTO builders (id, owner_id, name, merchant_id) VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE SET owner_id = excluded.owner_id, merchant_id = excluded.merchant_id`,
    [F.builder, F.user, F.merchantName, F.merchant]);
  const l = F.listing;
  await q(`INSERT INTO builder_offerings (id, builder_id, name, description, price_minor, currency, active)
           VALUES ($1, $2, $3, $4, $5, $6, true)
           ON CONFLICT (id) DO UPDATE SET description = excluded.description, price_minor = excluded.price_minor, active = true`,
    [l.id, F.builder, l.name, l.description, l.priceMinor, l.currency]);
}

/** Applies the fixture (idempotent); the slice fixtures must be applied first (the district). */
export async function applyPassportE2eFixtures(pool) {
  const q = (sql, args) => pool.query(sql, args);
  for (const step of [applyUser, applyMerchant, applyCatalogue]) await step(q);
}
