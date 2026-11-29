/**
 * The Deed flow in the database (M4, migration 025): street plots, plot
 * holds, the construction site a hold creates, and opening or closing a house.
 * Plain functions taking a PostgresStore, so the store's snapshot-tested API
 * is unchanged.
 *
 * Holds and concurrency: every hold, release and publish runs in one
 * transaction that takes the same per-user advisory lock as house allocation
 * (store/plots.mjs), then locks the plot row FOR UPDATE, so two members racing
 * for one plot are serialised and exactly one wins; plot_holds' keys (one per
 * plot, one per user) and properties' unique plot back that up. Expiry uses
 * the database clock: an expired hold is swept before any read or write that
 * depends on it, which detaches its construction site from the plot (the
 * house and its draft are kept, unplaced) and frees the plot.
 */

import { planProperty, allocationFor } from "../provision.mjs";
import { AccessError } from "../entitlement.mjs";
import { slugCandidates } from "../house-slug.mjs";

const LOCK_PREFIX = "nervix:provision:"; // shared with allocateHouse: one user's house writes never interleave
const UNIQUE_VIOLATION = "23505";
const SLUG_UNIQUE = "properties_slug_key";
const MAX_ATTEMPTS = 4;

export class DeedError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = code;
    this.code = code;
    this.status = status;
  }
}

const refuse = (code, status, message) => {
  throw new DeedError(code, status, message);
};

const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

async function inTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Retries `work` in a fresh transaction when a concurrent writer took the same slug first. */
async function withSlugRetry(pool, work) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await inTransaction(pool, work);
    } catch (error) {
      if (error.code !== UNIQUE_VIOLATION || error.constraint !== SLUG_UNIQUE || attempt >= MAX_ATTEMPTS) throw error;
    }
  }
}

const lockUser = (q, userId) => q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`${LOCK_PREFIX}${userId}`]);

const audit = (q, actorId, action, subject, detail) =>
  q.query("INSERT INTO audit_events (actor_id, action, subject, detail) VALUES ($1, $2, $3, $4)", [actorId, action, subject, JSON.stringify(detail)]);

const holdOf = (r) => r && Object.freeze({
  plotId: r.plot_id, userId: r.user_id, merchantId: r.merchant_id, propertyId: r.property_id, expiresAt: iso(r.expires_at),
});

/** Detaches an unopened house from its plot (kept, with its draft) and deletes the hold. */
async function releaseRow(q, hold, actorId, cause) {
  await q.query(
    `UPDATE properties SET plot_id = NULL, slot_id = 'unplaced:' || id, address = 'unplaced'
      WHERE id = $1 AND stage <> 'open'`, [hold.propertyId]);
  await q.query("DELETE FROM plot_holds WHERE plot_id = $1", [hold.plotId]);
  await audit(q, actorId, "plot.release", hold.plotId, { propertyId: hold.propertyId, cause });
}

/** Releases every expired hold matching `where` (row-locked, skipping rows another transaction holds). */
async function sweep(q, where = "TRUE", values = []) {
  const { rows } = await q.query(
    `SELECT * FROM plot_holds WHERE expires_at <= now() AND (${where}) FOR UPDATE SKIP LOCKED`, values);
  for (const r of rows) await releaseRow(q, holdOf(r), null, "expired");
  return rows.length;
}

/** Releases every expired hold now. Returns how many were released. */
export async function sweepExpiredHolds(store) {
  return inTransaction(store.pool, (q) => sweep(q));
}

/** Street plots nobody holds or builds on, in street order, after sweeping expired holds. */
export async function listAvailablePlots(store) {
  await sweepExpiredHolds(store);
  const { rows } = await store.pool.query(
    `SELECT pl.id, pl.district, pl.template FROM plots pl
      WHERE pl.street
        AND NOT EXISTS (SELECT 1 FROM properties p WHERE p.plot_id = pl.id OR p.slot_id = pl.id)
        AND NOT EXISTS (SELECT 1 FROM plot_holds h WHERE h.plot_id = pl.id)
      ORDER BY pl.sort_order, pl.id`);
  return Object.freeze(rows.map((r) => Object.freeze({ plotId: r.id, district: r.district, template: r.template })));
}

async function freeSlug(q, base, ownId = null) {
  for (const candidate of slugCandidates(base)) {
    const { rows } = await q.query("SELECT 1 FROM properties WHERE slug = $1 AND id IS DISTINCT FROM $2", [candidate, ownId]);
    if (rows.length === 0) return candidate;
  }
  return refuse("slug_taken", 409, "no free address for this name; choose one");
}

async function lockStreetPlot(q, plotId) {
  const { rows } = await q.query("SELECT id, district, template, street FROM plots WHERE id = $1 FOR UPDATE", [plotId]);
  if (!rows[0]?.street) refuse("unknown_plot", 404, "no such street plot");
  return rows[0];
}

/** The caller's house, placed on `plot` (an unplaced one moves there; none yet: a new construction site). */
async function placeHouse(q, { userId, merchantId, plot, slugName }) {
  const { rows } = await q.query("SELECT id, merchant_id, plot_id, stage, slug FROM properties WHERE owner_id = $1 FOR UPDATE", [userId]);
  const own = rows[0];
  if (own?.plot_id) refuse("already_housed", 409, "your house already stands on a plot");
  if (own?.merchant_id && own.merchant_id !== merchantId) throw new AccessError("this house is bound to another merchant", "cross_owner");
  if (own) {
    const slug = own.slug ?? await freeSlug(q, slugName, own.id);
    await q.query(
      `UPDATE properties SET plot_id = $2, slot_id = $2, district = $3, template = $4, address = $5, merchant_id = $6, slug = $7
        WHERE id = $1`, [own.id, plot.id, plot.district, plot.template, `${plot.district}/${plot.id}`, merchantId, slug]);
    return { propertyId: own.id, slug, created: false };
  }
  const planned = planProperty({ userId, merchantId, allocation: allocationFor("merchant"), plot });
  const slug = await freeSlug(q, slugName);
  await q.query(
    `INSERT INTO properties (id, owner_id, merchant_id, plot_id, slot_id, district, template, address, published, stage, slug)
     VALUES ($1, $2, $3, $4, $4, $5, $6, $7, false, 'construction', $8)`,
    [planned.id, userId, merchantId, plot.id, plot.district, plot.template, planned.address, slug]);
  return { propertyId: planned.id, slug, created: true };
}

async function holdOnce(q, { userId, merchantId, plotId, ttlMs, slugName }) {
  await lockUser(q, userId);
  const plot = await lockStreetPlot(q, plotId);
  await sweep(q, "plot_id = $1 OR user_id = $2", [plotId, userId]);
  const current = holdOf((await q.query("SELECT * FROM plot_holds WHERE plot_id = $1", [plotId])).rows[0]);
  if (current) {
    if (current.userId !== userId) refuse("plot_held", 409, "another member holds this plot");
    return { hold: current, created: false };
  }
  const built = await q.query("SELECT owner_id FROM properties WHERE plot_id = $1 OR slot_id = $1", [plotId]);
  if (built.rows.length) refuse(built.rows[0].owner_id === userId ? "already_housed" : "plot_taken", 409, "this plot is built on");
  const mine = await q.query("SELECT plot_id FROM plot_holds WHERE user_id = $1", [userId]);
  if (mine.rows.length) refuse("already_holding", 409, "release your other plot first");
  const placed = await placeHouse(q, { userId, merchantId, plot, slugName });
  const { rows } = await q.query(
    `INSERT INTO plot_holds (plot_id, user_id, merchant_id, property_id, expires_at)
     VALUES ($1, $2, $3, $4, now() + $5 * interval '1 millisecond') RETURNING *`,
    [plotId, userId, merchantId, placed.propertyId, ttlMs]);
  await audit(q, userId, "plot.hold", plotId, { propertyId: placed.propertyId, created: placed.created });
  return { hold: holdOf(rows[0]), created: true };
}

/**
 * Holds a street plot for the caller (authorizePlotHold already passed) and
 * puts their house on it as a construction site. Idempotent for the holder:
 * holding the same plot again returns the existing hold unchanged (it is not
 * extended). Throws DeedError: unknown_plot 404, plot_held / plot_taken /
 * already_holding / already_housed / slug_taken 409.
 */
export async function holdPlot(store, { userId, merchantId, merchantName, plotId, ttlMs }) {
  return withSlugRetry(store.pool, (q) => holdOnce(q, { userId, merchantId, plotId, ttlMs, slugName: merchantName }));
}

/** Releases the caller's own hold on `plotId` (its house is detached, its draft kept). Throws no_hold 404. */
export async function releasePlot(store, { userId, plotId }) {
  return inTransaction(store.pool, async (q) => {
    await lockUser(q, userId);
    const hold = holdOf((await q.query("SELECT * FROM plot_holds WHERE plot_id = $1 AND user_id = $2 FOR UPDATE", [plotId, userId])).rows[0]);
    if (!hold) refuse("no_hold", 404, "you hold no such plot");
    await releaseRow(q, hold, userId, "released");
    return { released: true, plotId };
  });
}

/** The caller's live hold, or null (expired ones are swept first). */
export async function holdOfUser(store, userId) {
  if (!userId) return null;
  await inTransaction(store.pool, (q) => sweep(q, "user_id = $1", [userId]));
  return holdOf((await store.pool.query("SELECT * FROM plot_holds WHERE user_id = $1", [userId])).rows[0]) ?? null;
}

/** Deed fields of one house: stage, plot and slug (getHouse keeps its snapshot-tested shape). Null when unknown. */
export async function houseDeed(store, propertyId) {
  if (!propertyId) return null;
  const { rows } = await store.pool.query(
    "SELECT id, plot_id, stage, slug, published_at, published_by FROM properties WHERE id = $1", [propertyId]);
  const r = rows[0];
  return r ? Object.freeze({ propertyId: r.id, plotId: r.plot_id, stage: r.stage, slug: r.slug, publishedAt: iso(r.published_at), publishedBy: r.published_by }) : null;
}

/**
 * Whether this house may open on its plot (authorizePublish's `placement`):
 * on a plot, and either placed for good (no hold: published before, or placed
 * before M4) or held by its owner and the hold not expired.
 */
export async function placementOf(store, house) {
  if (!house?.plotId) return Object.freeze({ ok: false, code: "plot_required" });
  const { rows } = await store.pool.query(
    "SELECT user_id, expires_at <= now() AS expired FROM plot_holds WHERE property_id = $1", [house.propertyId]);
  const hold = rows[0];
  if (!hold) return Object.freeze({ ok: true, held: false });
  if (hold.user_id !== house.ownerId) return Object.freeze({ ok: false, code: "plot_required" });
  return hold.expired ? Object.freeze({ ok: false, code: "hold_expired" }) : Object.freeze({ ok: true, held: true });
}

/**
 * Opens the house (requirePublish already passed): stage 'open', stamped, a
 * slug if it has none, and its hold is fulfilled (deleted), so the plot is
 * its own for good. The hold is re-checked under lock, so one that expired
 * after the authority check still refuses.
 */
export async function publishHouse(store, { propertyId, userId, merchantName }) {
  return withSlugRetry(store.pool, async (q) => {
    await lockUser(q, userId);
    const { rows } = await q.query("SELECT id, plot_id, slug FROM properties WHERE id = $1 FOR UPDATE", [propertyId]);
    if (!rows[0]?.plot_id) throw new AccessError("hold a plot for this house first", "plot_required");
    const hold = (await q.query("SELECT expires_at <= now() AS expired FROM plot_holds WHERE property_id = $1 FOR UPDATE", [propertyId])).rows[0];
    if (hold?.expired) throw new AccessError("your plot hold expired; hold a plot again", "hold_expired");
    const slug = rows[0].slug ?? await freeSlug(q, merchantName, propertyId);
    await q.query(
      `UPDATE properties SET stage = 'open', published = true, published_at = now(), published_by = $2, slug = $3 WHERE id = $1`,
      [propertyId, userId, slug]);
    await q.query("DELETE FROM plot_holds WHERE property_id = $1", [propertyId]);
    await audit(q, userId, "house.publish", propertyId, { slug });
    return null;
  }).then(() => houseDeed(store, propertyId));
}

/** Closes an open house (stage 'closed'); a house that is not open is left as it is. */
export async function unpublishHouse(store, { propertyId, userId }) {
  await inTransaction(store.pool, async (q) => {
    const { rowCount } = await q.query("UPDATE properties SET stage = 'closed', published = false WHERE id = $1 AND stage = 'open'", [propertyId]);
    if (rowCount) await audit(q, userId, "house.unpublish", propertyId, {});
  });
  return houseDeed(store, propertyId);
}

/**
 * Closes every open house of a merchant inside the caller's transaction `q`
 * (passport revocation, plan 7A): returns the closed property ids, audited.
 */
export async function closeMerchantHouses(q, merchantId, actorId, cause) {
  const { rows } = await q.query(
    "UPDATE properties SET stage = 'closed', published = false WHERE merchant_id = $1 AND stage = 'open' RETURNING id", [merchantId]);
  for (const r of rows) await audit(q, actorId ?? null, "house.close", r.id, { merchantId, cause });
  return rows.map((r) => r.id);
}

/** Saves the draft's address (slug) and shop name; refuses a slug another house uses (409 slug_taken). */
export async function saveDeedDraft(store, { propertyId, merchantId, slug, name, userId }) {
  try {
    await inTransaction(store.pool, async (q) => {
      if (slug !== undefined) await q.query("UPDATE properties SET slug = $2 WHERE id = $1", [propertyId, slug]);
      if (name !== undefined) await q.query("UPDATE merchants SET name = $2 WHERE id = $1", [merchantId, name]);
      await audit(q, userId, "house.draft", propertyId, { fields: [slug !== undefined && "slug", name !== undefined && "name"].filter(Boolean) });
    });
  } catch (error) {
    if (error.code === UNIQUE_VIOLATION && error.constraint === SLUG_UNIQUE) refuse("slug_taken", 409, "another house uses this address");
    throw error;
  }
  return houseDeed(store, propertyId);
}

/**
 * Creates the user's merchant record when a merchant membership is granted
 * and they have none (plan 2.2: the grant makes a pending merchant). Runs in
 * the grant's transaction `q`. The id is stable per user, so a retry is a no-op.
 */
export async function ensureMemberMerchant(q, userId, merchantId) {
  await q.query(
    `INSERT INTO merchants (id, owner_id, business_type, name, created_via)
     SELECT $2, u.id, 'merchant', left(coalesce(nullif(trim(u.display_name), ''), 'New shop'), 80), 'membership'
       FROM users u
      WHERE u.id = $1 AND NOT EXISTS (SELECT 1 FROM merchants m WHERE m.owner_id = $1)
     ON CONFLICT (id) DO NOTHING`, [userId, merchantId]);
}
