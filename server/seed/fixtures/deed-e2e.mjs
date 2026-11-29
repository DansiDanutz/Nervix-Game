/**
 * E2E-only Deed fixture (M4): a merchant member who has not built a shop yet.
 * Test data only, applied by the E2E prepare after the slice fixtures (never
 * by the slice seeder, so no other suite's counts change).
 *
 * - usr_deed: a finished profile and a merchant_membership trial row (is_test);
 * - mer_deed: unverified, not suspended, and no house: the wizard's plot hold
 *   creates it;
 * - its Business passport is ready (every part checked) and waits in the
 *   admin queue, so the E2E's admin approval is the only verification;
 * - bld_deed with one priced, described listing (the passport offer).
 *
 * slot-14 is the contract street plot the E2E holds (free in the E2E world).
 * slot-13 is the plot the starting-journey E2E (a brand-new member) holds: the
 * slice fixtures put the hidden unverified merchant's house there, so this
 * fixture moves that house off the street (unplaced, like a released house).
 * deed-flow.spec opens a shop on slot-14 for good, and the journey runs after it.
 */

export const DEED_E2E = Object.freeze({
  user: "usr_deed",
  displayName: "Deed Builder",
  session: "sess_fixture_deed",
  merchant: "mer_deed",
  merchantName: "Deed Lamp Shop",
  plot: "slot-14",
  /** The street plot the starting-journey E2E holds, and the hidden house that stood on it. */
  journeyPlot: "slot-13",
  journeyPlotHouse: "prop_unverified",
  builder: "bld_deed",
  listing: Object.freeze({ id: "off_deed_1", name: "Brass Lamp", description: "A brass desk lamp", priceMinor: 2400, currency: "EUR" }),
  passport: Object.freeze({ nervixpay: "demo_deed_shop", origin: "https://deed-shop.example.com", token: "d".repeat(32) }),
});

const F = DEED_E2E;

async function applyUser(q) {
  await q(`INSERT INTO users (id, email, display_name, role, email_verified, profile_completed)
           VALUES ($1, $2, $3, 'player', true, true)
           ON CONFLICT (id) DO UPDATE SET display_name = excluded.display_name, email_verified = true, profile_completed = true`,
    [F.user, `${F.user}@fixture.nervix.invalid`, F.displayName]);
  await q(`INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '7 days')
           ON CONFLICT (id) DO UPDATE SET expires_at = excluded.expires_at`, [F.session, F.user]);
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
  await q(`INSERT INTO builders (id, owner_id, name, merchant_id) VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE SET owner_id = excluded.owner_id, merchant_id = excluded.merchant_id`,
    [F.builder, F.user, F.merchantName, F.merchant]);
  const l = F.listing;
  await q(`INSERT INTO builder_offerings (id, builder_id, name, description, price_minor, currency, active)
           VALUES ($1, $2, $3, $4, $5, $6, true)
           ON CONFLICT (id) DO UPDATE SET description = excluded.description, price_minor = excluded.price_minor, active = true`,
    [l.id, F.builder, l.name, l.description, l.priceMinor, l.currency]);
}

/** Ready, as if the owner had passed every check: re-applying puts it back in the queue. */
async function applyPassport(q) {
  const p = F.passport;
  await q(`INSERT INTO business_passports (merchant_id, owner_id, nervixpay_merchant_id, nervixpay_checked_at, website_origin, website_token,
             website_method, website_verified_at, offer_listing_id, offer_checked_at, status, last_checked_at)
           VALUES ($1, $2, $3, now(), $4, $5, 'dns_txt', now(), $6, now(), 'ready', now())
           ON CONFLICT (merchant_id) DO UPDATE SET status = 'ready', decided_by = NULL, decided_at = NULL, reject_reason = NULL,
             rejected_version = NULL, revoke_cause = NULL, verified_by_passport = false, updated_at = now()`,
    [F.merchant, F.user, p.nervixpay, p.origin, p.token, F.listing.id]);
}

/**
 * No house, hold or cooldown is left from an earlier run (a retry on the same
 * database starts again from "no house", not already_housed). Runs before the
 * merchant is reset; only the fixture user's own rows are touched.
 */
async function clearDeedHouse(q) {
  await q("DELETE FROM plot_holds WHERE user_id = $1", [F.user]);
  await q("DELETE FROM plot_hold_cooldowns WHERE user_id = $1", [F.user]);
  await q("DELETE FROM house_profiles WHERE property_id IN (SELECT id FROM properties WHERE owner_id = $1)", [F.user]);
  await q("DELETE FROM properties WHERE owner_id = $1", [F.user]);
}

/** The journey plot is a free street plot: the hidden unverified house leaves it (unplaced), as a released house does. */
async function freeJourneyPlot(q) {
  await q(`UPDATE properties SET plot_id = NULL, slot_id = 'unplaced:' || id, address = 'unplaced'
           WHERE id = $1 AND plot_id = $2`, [F.journeyPlotHouse, F.journeyPlot]);
}

/** Applies the fixture (idempotent, and resets the fixture user's house); the slice fixtures must be applied first (the district and plots). */
export async function applyDeedE2eFixtures(pool) {
  const q = (sql, args) => pool.query(sql, args);
  for (const step of [applyUser, clearDeedHouse, applyMerchant, applyPassport, freeJourneyPlot]) await step(q);
}
