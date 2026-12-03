/**
 * The Deed flow (M4, plan sections 2.2 and 5): street plots, plot holds, the
 * wizard's draft, and opening or closing the shop. Every write is guarded by
 * a named authorizer (deed-authority.mjs); identity comes from the session
 * and nothing authoritative from the body. Every write is disabled in the
 * public demo (public-demo-policy.mjs).
 */

import { memberMerchantId } from "../provision.mjs";
import { AccessError, LEVELS, atLeast } from "../entitlement.mjs";
import { authorizePublish, checkFeaturedListings } from "../house-authority.mjs";
import { validateDraft, checkDraftIdentity } from "../deed.mjs";
import { loadDeedConfig } from "../deed-config.mjs";
import { clientKey, createClientLimiter } from "../client-limiter.mjs";
import {
  holdPlot, releasePlot, listAvailablePlots, holdOfUser, houseDeed, publishHouse, unpublishHouse, saveDeedDraft,
} from "../store/deed.mjs";
import { houseOfOwner } from "../store/houses.mjs";
import { guardedBy, plotHoldContext } from "./deed-authority.mjs";
import { publishContext } from "./guards.mjs";

/** Per-client budget for the public plot list (each read sweeps expired holds). */
export const AVAILABLE_PLOTS_RATE = Object.freeze({ burst: 30, perSecond: 5 });

const configs = new WeakMap();
/** The validated deed config (ctx.deedConfig when the context carries one). */
export function deedConfigOf(ctx) {
  if (ctx.deedConfig) return ctx.deedConfig;
  if (!configs.has(ctx)) configs.set(ctx, loadDeedConfig(ctx.env ?? process.env));
  return configs.get(ctx);
}

const holdView = (hold) => hold && Object.freeze({ plotId: hold.plotId, propertyId: hold.propertyId, expiresAt: hold.expiresAt });

/** The first reason this house may not open yet, or null (the same authorizer the publish route runs). */
function publishBlocker(context) {
  try {
    authorizePublish(context);
    return null;
  } catch (error) {
    if (error instanceof AccessError) return error.code;
    throw error;
  }
}

/** GET /me/deed: everything the wizard shows, all from the server. */
async function readDeed(ctx, params) {
  const { user, level, merchant } = await plotHoldContext(ctx, params);
  if (!user?.id) throw new AccessError("sign in first", "unauthorized");
  const store = ctx.db.store;
  const own = await houseOfOwner(store, user.id);
  const deed = own ? await houseDeed(store, own.id) : null;
  const hold = await holdOfUser(store, user.id);
  const profile = own ? await store.getHouseProfile(own.id) : null;
  const publish = own ? await publishContext(ctx, params, own.id) : null;
  return {
    member: atLeast(level, LEVELS.BUILD),
    ...(user.foundingMerchant && user.emailVerified && atLeast(level, LEVELS.BUILD) ? { foundingMerchant: true } : {}),
    merchant: merchant && { id: merchant.id, name: merchant.name, status: merchant.suspended ? "suspended" : merchant.verified ? "verified" : "pending" },
    // The shop's name and address are locked once the passport approval verified the merchant (B4).
    nameLocked: merchant?.verified === true,
    house: deed && { propertyId: deed.propertyId, plotId: deed.plotId, stage: deed.stage, slug: deed.slug, publishedAt: deed.publishedAt },
    hold: holdView(hold),
    profile: profile && { welcome: profile.welcome, decor: profile.decor },
    passport: publish?.passport ? { status: publish.passport.status } : null,
    publishBlocker: publish ? publishBlocker(publish) : "plot_required",
    holdTtlMinutes: deedConfigOf(ctx).holdTtlMinutes,
  };
}

export function createDeedRoutes(ctx) {
  const config = () => deedConfigOf(ctx);
  const store = () => ctx?.db?.store ?? null;
  const listLimit = createClientLimiter(AVAILABLE_PLOTS_RATE, ctx?.clock?.now ?? Date.now, "too many plot requests, retry shortly");
  let holdLimit = null;
  const limitHolds = (params) => {
    holdLimit ??= createClientLimiter(config().holdRate, ctx?.clock?.now ?? Date.now, "too many plot holds, retry shortly");
    holdLimit(clientKey(params));
  };

  return {
    // Public: which street plots a member could hold now. No database means none (fail closed).
    "GET /plots/available": async (_b, params) => {
      listLimit(clientKey(params));
      return { plots: store() ? await listAvailablePlots(store()) : [], holdTtlMinutes: config().holdTtlMinutes };
    },

    "POST /plots/:plotId/hold": guardedBy(ctx, "authorizePlotHold", async (_b, params, { user, merchant }) => {
      limitHolds(params);
      const { hold, created } = await holdPlot(store(), {
        userId: user.id, merchantId: merchant.id, merchantName: merchant.name, plotId: params.plotId,
        ttlMs: config().holdTtlMs, cooldownMs: config().holdCooldownMs,
      });
      return { hold: holdView(hold), created, house: await houseDeed(store(), hold.propertyId) };
    }),

    "DELETE /plots/:plotId/hold": guardedBy(ctx, "authorizePlotHold", async (_b, params, { user }) => {
      limitHolds(params);
      return releasePlot(store(), { userId: user.id, plotId: params.plotId });
    }),

    // A verified, invited World owner can initialise the Deed flow, with no membership or payment.
    "POST /me/deed/founding-merchant": guardedBy(ctx, "authorizeFoundingClaim", async (_body, _params, { user }) => {
      if (!await store().ensureFoundingMerchant(user.id, memberMerchantId(user.id))) {
        throw new AccessError("founding merchant access requires a verified profile", "forbidden");
      }
      return { ok: true };
    }),

    "GET /me/deed": async (_b, params) => readDeed(ctx, params),

    // The wizard's setup steps: never on an open house (authorizeDraftEdit refuses house_open).
    "PATCH /houses/:propertyId/draft": guardedBy(ctx, "authorizeDraftEdit", async (body, _params, { user, merchant, house }) => {
      const draft = validateDraft(body);
      checkDraftIdentity(draft, merchant, house);
      // The same rule as the live profile route: only this house's own listings may be featured.
      checkFeaturedListings(draft.profile?.display, house.listings.map((l) => l.id));
      if (draft.slug !== undefined || draft.name !== undefined) {
        await saveDeedDraft(store(), { propertyId: house.propertyId, merchantId: merchant.id, slug: draft.slug, name: draft.name, userId: user.id });
      }
      const profile = draft.profile ? await store().saveHouseProfile(house.propertyId, draft.profile, user.id) : await store().getHouseProfile(house.propertyId);
      return { house: await houseDeed(store(), house.propertyId), profile: { welcome: profile.welcome, decor: profile.decor } };
    }),

    "POST /houses/:propertyId/publish": guardedBy(ctx, "authorizePublish", async (_b, _params, { user, merchant, house }) => ({
      house: await publishHouse(store(), { propertyId: house.propertyId, userId: user.id, merchantName: merchant.name }),
    })),

    // Closing needs only ownership (authorizeHouseClose): an owner can always take their shop off the street.
    "POST /houses/:propertyId/unpublish": guardedBy(ctx, "authorizeHouseClose", async (_b, _params, { user, house }) => ({
      house: await unpublishHouse(store(), { propertyId: house.propertyId, userId: user.id }),
    })),
  };
}
