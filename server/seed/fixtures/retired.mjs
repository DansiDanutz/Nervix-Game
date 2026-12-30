/**
 * Retired fixture ids: the DanGG fixtures, renamed to OpenPlayers in 6a0eb3f, and
 * the demo shops whose plots our own products now have: Atlas Map Room (OpenGames,
 * slot-18) and Juniper Florist (Fake / Real, slot-17). A database seeded before
 * still holds them, so the public demo seed removes them before applying fixtures.
 */

export const RETIRED_FIXTURE_IDS = Object.freeze({
  users: Object.freeze(["usr_dangg", "usr_demo_atlas", "usr_demo_juniper"]),
  merchants: Object.freeze(["mer_dangg", "mer_demo_atlas", "mer_demo_juniper"]),
  properties: Object.freeze(["prop_dangg", "prop_demo_atlas", "prop_demo_juniper"]),
  builders: Object.freeze(["bld_dangg"]),
  offerings: Object.freeze(["off_dangg_1", "off_dangg_2"]),
  sessions: Object.freeze(["sess_fixture_dangg"]),
});

/**
 * Children before parents. Cascades cover avatars, presence, conversations,
 * agent configs, house profiles, plot holds, campaigns, passports and the like;
 * the statements below handle the references that do not cascade.
 */
const REMOVALS = Object.freeze([
  ["DELETE FROM builder_offerings WHERE id = ANY($1) OR builder_id = ANY($2)", ["offerings", "builders"]],
  ["DELETE FROM builders WHERE id = ANY($1) OR merchant_id = ANY($2) OR owner_id = ANY($3)", ["builders", "merchants", "users"]],
  ["DELETE FROM plot_holds WHERE user_id = ANY($1) OR merchant_id = ANY($2) OR property_id = ANY($3)", ["users", "merchants", "properties"]],
  ["DELETE FROM properties WHERE id = ANY($1) OR merchant_id = ANY($2) OR owner_id = ANY($3)", ["properties", "merchants", "users"]],
  ["UPDATE properties SET published_by = NULL WHERE published_by = ANY($1)", ["users"]],
  ["UPDATE house_profiles SET updated_by = NULL WHERE updated_by = ANY($1)", ["users"]],
  ["DELETE FROM orders WHERE merchant_id = ANY($1) OR buyer_id = ANY($2)", ["merchants", "users"]],
  ["DELETE FROM entitlements WHERE membership_order_id IN (SELECT id FROM membership_orders WHERE buyer_id = ANY($1))", ["users"]],
  ["DELETE FROM membership_orders WHERE buyer_id = ANY($1)", ["users"]],
  ["DELETE FROM merchants WHERE id = ANY($1) OR owner_id = ANY($2)", ["merchants", "users"]],
  ["UPDATE audit_events SET actor_id = NULL WHERE actor_id = ANY($1)", ["users"]],
  ["DELETE FROM sessions WHERE id = ANY($1) OR user_id = ANY($2)", ["sessions", "users"]],
  ["DELETE FROM users WHERE id = ANY($1)", ["users"]],
]);

/** Removes every retired fixture row and what refers to it. Idempotent. */
export async function removeRetiredFixtures(q) {
  for (const [text, keys] of REMOVALS) {
    await q(text, keys.map((key) => [...RETIRED_FIXTURE_IDS[key]]));
  }
}
