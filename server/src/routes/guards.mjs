/** Session identity and authority guards. Identity always comes from the session. */

import { resolveLevel, AccessError } from "../entitlement.mjs";
import { authorizeMerchantEdit, authorizePublish } from "../house-authority.mjs";
import { resolveMembership, ignoresTestRows } from "../membership.mjs";
import { isFixtureSessionId } from "../public-demo.mjs";
import { offerQualifies } from "../passport-checks.mjs";
import { passportDepsOf } from "./passport-context.mjs";
import { houseDeed, placementOf } from "../store/deed.mjs";
import { cookie } from "./http.mjs";

/**
 * The session user (HTTP and presence upgrades both come through here). In
 * public demo mode a fixture session id (sess_fixture*) is never looked up,
 * even if such a row exists: those ids are published in the repository.
 *
 * The user's membership entitlement rows are preloaded (one indexed query,
 * M3) onto a new user object as `memberships`, so resolveLevel stays
 * synchronous (plan section 2.2).
 */
export async function resolveUser({ db, publicDemo = false }, params) {
  const token = (params.req.headers.authorization ?? "").replace(/^Bearer /i, "").trim()
    || cookie(params.req, "nervix_session");
  if (!token || !db.store) return null;
  if (publicDemo && isFixtureSessionId(token)) return null;
  const user = await db.store.getSession(token);
  if (!user || typeof db.store.listMembershipRows !== "function") return user;
  return { ...user, memberships: await db.store.listMembershipRows(user.id) };
}

/** The authenticated caller and their eligibility level, from the session only. */
export async function caller(ctx, params) {
  const user = await resolveUser(ctx, params);
  return { user, level: resolveLevel({ user }) };
}

export function requireStore({ db }) {
  if (!db.store) throw new AccessError("merchant authority requires the database", "requires_database");
}

/** Picks the caller's merchant bound to this house, else their first record (for a precise denial). */
export function pickMerchant(merchants, house) {
  return merchants.find((m) => m.id === house?.merchantId) ?? merchants[0] ?? null;
}

export async function houseEditContext(ctx, params, propertyId) {
  requireStore(ctx);
  const { user, level } = await caller(ctx, params);
  const house = await ctx.db.store.getHouse(propertyId);
  const merchant = pickMerchant(await ctx.db.store.listMerchantsByOwner(user?.id), house);
  return { user, level, house, merchant };
}

/** houseEditContext with the house's deed fields (stage, plot, slug: migration 025) merged into `house`. */
export async function deedHouseContext(ctx, params, propertyId) {
  const edit = await houseEditContext(ctx, params, propertyId);
  const deed = edit.house ? await houseDeed(ctx.db.store, edit.house.propertyId) : null;
  return deed ? { ...edit, house: { ...edit.house, plotId: deed.plotId, stage: deed.stage, slug: deed.slug } } : edit;
}

/** Caller must be the verified owner of :merchantId. Client-supplied owner ids are ignored. */
export async function requireMerchantOwner(ctx, params) {
  requireStore(ctx);
  const { user, level } = await caller(ctx, params);
  const merchant = await ctx.db.store.getMerchant(params.merchantId);
  authorizeMerchantEdit({ user, level, merchant });
  return { user, merchant };
}

export async function requireAdmin(ctx, params) {
  requireStore(ctx);
  const { user } = await caller(ctx, params);
  if (!user || !(await ctx.db.store.isAdmin(user.id))) throw new AccessError("admin only", "forbidden");
  return user;
}

/**
 * Everything authorizePublish decides on, from trusted records only: the
 * session user and level, the house, the caller's merchant bound to it, the
 * user's membership (preloaded rows; demo and test rows ignored in live mode),
 * that merchant's Business Passport and its offer listing's verdict now, and
 * the house's plot placement (a live hold of its own, or placed for good).
 */
export async function publishContext(ctx, params, propertyId) {
  const edit = await deedHouseContext(ctx, params, propertyId);
  const env = ctx.env ?? process.env;
  const now = ctx.clock?.now ?? Date.now;
  const membership = resolveMembership(edit.user?.memberships ?? [], { now: now(), ignoreTest: ignoresTestRows(env) });
  const passport = edit.merchant ? await ctx.db.store.getPassport(edit.merchant.id) : null;
  // The offer is re-validated from the listing row now: the stored part may predate an edit or a removal.
  const offer = passport?.offerListingId
    ? offerQualifies(await ctx.db.store.getMerchantOffer(edit.merchant.id, passport.offerListingId), passportDepsOf(ctx).config)
    : null;
  const placement = await placementOf(ctx.db.store, edit.house);
  return { ...edit, membership, passport, offer, placement };
}

/**
 * The publish guard (plan 2.2, T7, T22): POST /houses/:id/publish and
 * /unpublish (M4) call it; a later design publish must too.
 */
export async function requirePublish(ctx, params, propertyId) {
  const context = await publishContext(ctx, params, propertyId);
  authorizePublish(context);
  return context;
}
