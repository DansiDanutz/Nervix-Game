/**
 * Route authority (M4, plan 2.2, T7): a house or plot write route is built
 * with `guardedBy(ctx, authorizer, handler)`. The wrapper builds that
 * authorizer's context from trusted records only (the session, the store),
 * runs the authorizer before the handler, and marks the handler with the
 * authorizer's name. test/route-authority.test.mjs reads the marks off the
 * real route table, so the route-to-authorizer map can never drift from what
 * runs: in particular authorizeDraftEdit is never on a route that writes a
 * live house.
 */

import { authorizeFoundingClaim, authorizeDraftEdit, authorizeHouseClose, authorizeHouseEdit, authorizePlotHold, authorizePublish } from "../house-authority.mjs";
import { DeedError } from "../store/deed.mjs";
import { houseOfOwner } from "../store/houses.mjs";
import { caller, requireStore, houseEditContext, deedHouseContext, publishContext } from "./guards.mjs";
import { chooseMerchant } from "./businesses.mjs";
import { httpResponse } from "./http.mjs";

/** The session user, level and their merchant (the one bound to their house, else a usable one). */
export async function plotHoldContext(ctx, params) {
  requireStore(ctx);
  const { user, level } = await caller(ctx, params);
  if (!user?.id) return { user, level, merchant: null };
  const bound = await houseOfOwner(ctx.db.store, user.id);
  const merchant = chooseMerchant(await ctx.db.store.listMerchantsByOwner(user.id), bound?.merchantId);
  return { user, level, merchant };
}

export const AUTHORITIES = Object.freeze({
  authorizeFoundingClaim: Object.freeze({ check: authorizeFoundingClaim, context: (ctx, params) => { requireStore(ctx); return caller(ctx, params); } }),
  authorizePlotHold: Object.freeze({ check: authorizePlotHold, context: plotHoldContext }),
  authorizeDraftEdit: Object.freeze({ check: authorizeDraftEdit, context: (ctx, params) => deedHouseContext(ctx, params, params.propertyId) }),
  authorizeHouseEdit: Object.freeze({ check: authorizeHouseEdit, context: (ctx, params) => houseEditContext(ctx, params, params.propertyId) }),
  authorizePublish: Object.freeze({ check: authorizePublish, context: (ctx, params) => publishContext(ctx, params, params.propertyId) }),
  authorizeHouseClose: Object.freeze({ check: authorizeHouseClose, context: (ctx, params) => deedHouseContext(ctx, params, params.propertyId) }),
});

/**
 * `handler(body, params, context)` behind the named authorizer. A DeedError
 * becomes its own status (404, 409); everything else goes to the dispatcher.
 */
export function guardedBy(ctx, authority, handler) {
  const entry = AUTHORITIES[authority];
  if (!entry) throw new Error(`unknown authorizer ${authority}`);
  const route = async (body, params) => {
    try {
      const context = await entry.context(ctx, params);
      entry.check(context);
      return await handler(body ?? {}, params, context);
    } catch (error) {
      if (error instanceof DeedError) return httpResponse(error.status, { ...error.detail, error: error.code, message: error.message });
      throw error;
    }
  };
  return Object.freeze(Object.assign(route, { authority }));
}
