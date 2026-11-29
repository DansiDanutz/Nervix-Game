/** Published businesses, provisioning by the session user, and their catalogues. */

import { LEVELS, requireLevel, safeAppUrl, AccessError } from "../entitlement.mjs";
import { authorizeMerchantEdit, authorizeHouseEdit, authorizePlotHold, canEditHouse } from "../house-authority.mjs";
import { validateProduct, publiclyListed } from "../merchants.mjs";
import { allocateHouse } from "../store/plots.mjs";
import { houseOfOwner } from "../store/houses.mjs";
import { caller, requireStore, houseEditContext } from "./guards.mjs";
import { readMe } from "./me.mjs";

/** The caller's merchant: the one bound to their house, else a usable one, else the first (for a precise denial). */
export function chooseMerchant(merchants, boundMerchantId = null) {
  return merchants.find((m) => m.id === boundMerchantId)
    ?? merchants.find((m) => m.verified && !m.suspended)
    ?? merchants[0]
    ?? null;
}

/** No house yet, and provisioning will not make one: the Deed wizard's plot hold does. */
const NO_HOUSE = Object.freeze({ property: null, created: false });

/** A merchant of the Deed flow (M4): made by a merchant membership grant, it gets its plot only through a hold. */
export const inDeedFlow = (merchant) => merchant?.createdVia === "membership";

/**
 * Provisions (or returns) the session user's house. Any userId in the body is
 * ignored. Shared by POST /businesses and POST /merchants/provision.
 *
 * A Deed-flow merchant (starting-version B2) is never put on a plot here: the
 * wizard's plot hold chooses and allocates it. Provisioning only returns the
 * house it already has, else { property: null, created: false }, and needs
 * what a hold needs (authorizePlotHold), so a pending member gets a quiet 200.
 * A legacy merchant keeps the old rule: verified, and a house allocated on a
 * free non-street plot in one database transaction.
 */
export async function provisionForCaller(ctx, params, body) {
  const { db } = ctx;
  const { user, level } = await caller(ctx, params);
  requireLevel(level, LEVELS.BUILD);
  requireStore(ctx);
  const bound = await houseOfOwner(db.store, user.id);
  const merchant = chooseMerchant(await db.store.listMerchantsByOwner(user.id), bound?.merchantId);
  if (inDeedFlow(merchant)) {
    authorizePlotHold({ user, level, merchant });
    if (!bound) return NO_HOUSE;
  } else {
    authorizeMerchantEdit({ user, level, merchant });
  }

  const result = await allocateHouse(db.store, { userId: user.id, merchantId: merchant.id, businessType: body.businessType ?? "merchant" });
  if (result.property && result.property.merchantId !== merchant.id) {
    throw new AccessError("this house is bound to another merchant", "cross_owner");
  }
  return result;
}

/**
 * A catalogue is public under the shared rule (this house published, its
 * merchant verified and not suspended), else visible only to whoever may
 * edit that house (M3).
 */
async function catalogVisible(ctx, params, property) {
  const merchant = property.merchantId ? await ctx.db.store.getMerchantVisibility(property.merchantId) : null;
  if (merchant && publiclyListed({ ...merchant, published: property.published })) return true;
  return canEditHouse(await houseEditContext(ctx, params, property.id));
}

export function createBusinessRoutes(ctx) {
  const { db } = ctx;
  return {
    "GET /businesses": async (_b, params) => {
      const me = await readMe(ctx, params);
      requireLevel(me.level, LEVELS.BROWSE);
      return { businesses: await db.store.listPublishedProperties() };
    },

    "POST /businesses": async (body, params) => provisionForCaller(ctx, params, body),

    "GET /businesses/:id/catalog": async (_b, params) => {
      const me = await readMe(ctx, params);
      requireLevel(me.level, LEVELS.BROWSE);
      const property = db.store ? await db.store.getProperty(params.id) : null;
      if (!property || !(await catalogVisible(ctx, params, property))) return { error: "not_found" };
      // Products live under the house's merchant, the same key the owner writes with.
      const items = property.merchantId ? await db.store.listProducts(property.merchantId) : [];
      return { items: items.map((i) => ({ ...i, appUrl: i.appUrl ?? null })) };
    },

    "POST /businesses/:id/products": async (body, params) => {
      const { user, level, house, merchant } = await houseEditContext(ctx, params, params.id);
      authorizeHouseEdit({ user, level, merchant, house });
      const validated = validateProduct(body);
      const safe = body.appUrl ? safeAppUrl(body.appUrl) : null;
      if (body.appUrl && !safe) return { error: "unsafe_app_url" };
      const product = safe ? { ...validated, appUrl: safe } : validated;
      await db.store.upsertProduct(house.merchantId, product);
      return { product };
    },
  };
}
