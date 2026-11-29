/**
 * Deed flow (M4) integration harness: the passport harness (throwaway
 * database, real routes in-process, fake internet) plus members who have a
 * pending merchant record and a catalogue but no house yet, the way the
 * wizard starts. Hold budgets are raised so racing tests are not rate limited,
 * and open shops are re-checked on every directory read.
 */
import { passportHarness, sessionOf } from "./passport-harness.mjs";

export { sessionOf };

export const DEED_ENV = Object.freeze({ NERVIX_PLOT_HOLD_BURST: "100", NERVIX_PLOT_HOLD_INTERVAL_SECONDS: "1", NERVIX_SHOP_STANDING_SWEEP_SECONDS: "0" });

export function deedHarness(prefix) {
  const h = passportHarness({ prefix, env: DEED_ENV });

  /** A merchant member: membership trial row, unverified merchant, catalogue with one listing, no house. */
  h.newMember = async (key, { member = true } = {}) => {
    const owner = await h.newUser(key, { member });
    const merchantId = `mer_m4_${key}`;
    await h.pool.query("INSERT INTO merchants (id, owner_id, business_type, name) VALUES ($1, $2, 'merchant', $3)", [merchantId, owner, `Shop ${key}`]);
    await h.pool.query("INSERT INTO builders (id, owner_id, name, merchant_id) VALUES ($1, $2, $1, $3)", [`bld_m4_${key}`, owner, merchantId]);
    await h.pool.query(`INSERT INTO builder_offerings (id, builder_id, name, description, price_minor, currency, active) VALUES ($1, $2, $1, 'A real thing', 500, 'USDC', true)`,
      [`off_${key}_1`, `bld_m4_${key}`]);
    return { key, owner, merchantId, host: `${key}.shop.example.com` };
  };

  h.hold = (m, plotId) => h.call("POST", `/plots/${plotId}/hold`, m?.key);
  h.release = (m, plotId) => h.call("DELETE", `/plots/${plotId}/hold`, m?.key, {});
  h.available = async () => (await h.call("GET", "/plots/available")).body.plots.map((p) => p.plotId);
  h.world = async () => (await h.call("GET", "/world/houses")).body.houses;
  h.deed = async (m) => (await h.call("GET", "/me/deed", m.key)).body;
  h.expireHold = (plotId) => h.sql("UPDATE plot_holds SET expires_at = now() - interval '1 second' WHERE plot_id = $1", [plotId]);

  /** Holds `plotId`, completes and approves the passport: everything publishing needs. */
  h.readyToPublish = async (m, plotId) => {
    const held = await h.hold(m, plotId);
    if (held.status !== 200) throw new Error(`hold ${plotId}: ${JSON.stringify(held.body)}`);
    await h.completePassport(m);
    const approved = await h.approve(m);
    if (approved.status !== 200) throw new Error(`approve: ${JSON.stringify(approved.body)}`);
    return held.body.house.propertyId;
  };

  return h;
}
