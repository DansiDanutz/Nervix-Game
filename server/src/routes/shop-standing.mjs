/**
 * A shop's standing (M4 review R3): what opening it needs beyond ownership
 * and the plot (an active merchant membership, an approved Business Passport
 * whose offer still qualifies), read from trusted records only. publishContext
 * reads it for authorizePublish; the standing sweep closes an open shop that
 * has lost it, so a lapsed membership or an offer that stopped qualifying
 * takes the shop off the street, not only passport revocation.
 */

import { pilotFor } from "../founding-merchants.mjs";
import { resolveMembership, ignoresTestRows } from "../membership.mjs";
import { offerQualifies } from "../passport-checks.mjs";
import { passportDepsOf } from "./passport-context.mjs";
import { closeHouse, listOpenedShops } from "../store/deed.mjs";

/** Membership, passport and offer verdict for one owner's merchant, as of now. */
export async function standingOf(ctx, { memberships, ownerId, ownerVerified, merchantId }) {
  const env = ctx.env ?? process.env;
  const now = ctx.clock?.now ?? Date.now;
  const membership = resolveMembership(memberships ?? [], { now: now(), ignoreTest: ignoresTestRows(env) });
  const passport = merchantId ? await ctx.db.store.getPassport(merchantId) : null;
  // The offer is re-validated from the listing row now: the stored part may predate an edit or a removal.
  const offer = passport?.offerListingId
    ? offerQualifies(await ctx.db.store.getMerchantOffer(merchantId, passport.offerListingId), passportDepsOf(ctx).config)
    : null;
  const pilot = pilotFor(ctx);
  const pilotBuild = ownerVerified === true && pilot.has(ownerId) && passport?.ownerId === ownerId
    && passport?.nervixpayMerchantId === pilot.get(ownerId);
  return Object.freeze({ membership, pilotBuild, passport, offer });
}

/** Why a shop with this standing may not stay open, or null (the same rules authorizePublish applies). */
export function standingLapse({ membership, pilotBuild, passport, offer }, merchantId) {
  if (membership?.build !== true && pilotBuild !== true) return "membership_lapsed";
  if (passport?.status !== "approved" || passport.merchantId !== merchantId) return "passport_required";
  if (offer?.ok !== true) return "offer_unqualified";
  return null;
}

/** Re-checks every shop opened through the publish route and closes those that lapsed. Returns the closed ids. */
export async function closeLapsedShops(ctx) {
  const store = ctx.db.store;
  const closed = [];
  for (const shop of await listOpenedShops(store)) {
    const standing = await standingOf(ctx, { memberships: await store.listMembershipRows(shop.ownerId), ownerId: shop.ownerId, ownerVerified: shop.ownerVerified, merchantId: shop.merchantId });
    const cause = standingLapse(standing, shop.merchantId);
    if (cause && (await closeHouse(store, shop.propertyId, cause))) closed.push(shop.propertyId);
  }
  return closed;
}

/**
 * The sweep, run at most once per `intervalMs` (0: on every call) and never
 * twice at once; concurrent callers share the running sweep.
 */
export function createStandingSweep(ctx, intervalMs, now = Date.now) {
  let last = -Infinity;
  let running = null;
  return async function sweepStanding() {
    if (!ctx?.db?.store) return [];
    if (running) return running;
    if (intervalMs > 0 && now() - last < intervalMs) return [];
    last = now();
    running = closeLapsedShops(ctx).finally(() => {
      running = null;
    });
    return running;
  };
}
