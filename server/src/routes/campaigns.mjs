/**
 * Paid campaigns and ad placements (demo state machine, persisted when a store exists).
 *
 * M1 (T1): every campaign write needs the verified owner of the campaign's
 * merchant (from the session; anonymous 401, anyone else 403). The price is
 * the placement's, read from ad_placements; body prices are ignored. A
 * campaign is never marked paid from a request body: POST /campaigns/:id/pay
 * answers 403 until the payment webhook path lands (M3). `tick` runs on the
 * server clock. Pause and cancel stop an ad (a paused campaign is not
 * servable), so they need only ownership: a suspended or lapsed owner can
 * still take their campaign down, but not create, resume or pay for one.
 */

import {
  createCampaign, requestPayment, tick, pause, resume, cancel,
  servableCampaign, findConflict, CampaignError,
} from "../campaigns.mjs";
import { AccessError } from "../entitlement.mjs";
import { caller, requireMerchantOwner, requireStore } from "./guards.mjs";

const DEMO_PLACEMENT = Object.freeze({ id: "plaza-1", kind: "noticeboard", priceMinor: 5000, currency: "EUR" });

/** A signed-in caller first, so an anonymous write is 401 whatever it names. */
async function requireSignedIn(ctx, params) {
  requireStore(ctx);
  const { user } = await caller(ctx, params);
  if (!user) throw new AccessError("sign in to manage campaigns", "unauthorized");
}

/** The verified owner of `merchantId`; returns the merchant's owner id for campaigns.owner_id. */
async function requireCampaignOwner(ctx, params, merchantId) {
  const { merchant } = await requireMerchantOwner(ctx, { ...params, merchantId });
  return merchant.ownerId;
}

/** The signed-in owner of `merchantId`, whatever the merchant's standing; for transitions that only stop an ad. */
async function requireOwnershipOnly(ctx, params, merchantId) {
  const { user } = await caller(ctx, params);
  const merchant = await ctx.db.store.getMerchant(merchantId);
  if (!merchant || merchant.ownerId !== user.id) throw new AccessError("only the merchant's owner may manage this campaign", "forbidden");
  return merchant.ownerId;
}

/**
 * POST /campaigns/:id/<action>: the owner applies one transition to the
 * campaign and persists it. `stopsAd` transitions need ownership only.
 */
function transition(ctx, apply, { stopsAd = false } = {}) {
  const { db } = ctx;
  const authorize = stopsAd ? requireOwnershipOnly : requireCampaignOwner;
  return async (body, params) => {
    await requireSignedIn(ctx, params);
    const current = db.campaigns.find((c) => c.id === params.id);
    if (!current) return { error: "not_found" };
    const ownerId = await authorize(ctx, params, current.merchantId);
    const next = apply(current, body);
    await db.store.saveCampaign(next, { ownerId });
    db.campaigns = db.campaigns.map((c) => (c.id === next.id ? next : c));
    return { campaign: next };
  };
}

/** Builds a draft priced by its placement; the body's priceMinor and currency never count. */
async function pricedDraft(db, body) {
  const placement = await db.store.getPlacement(body.placementId);
  if (!placement) throw new CampaignError("unknown placement");
  return createCampaign({ ...body, priceMinor: placement.priceMinor, currency: placement.currency });
}

const refusePayment = async () => {
  throw new AccessError("campaign payments are confirmed only by the payment provider", "payment_unverified");
};

/**
 * Filters campaigns to verified, unsuspended merchants for public callers.
 * The signed-in owner of an unverified/suspended merchant still sees their own
 * campaigns so they can pause or cancel them.
 */
async function visibleCampaigns(ctx, params, campaigns) {
  if (campaigns.length === 0) return campaigns;
  const { user } = params?.req ? await caller(ctx, params) : { user: null };
  const lookup = typeof ctx.db.store.getMerchantVisibility === "function"
    ? (id) => ctx.db.store.getMerchantVisibility(id)
    : (id) => ctx.db.store.getMerchant(id);
  const standing = new Map();
  for (const merchantId of new Set(campaigns.map((c) => c.merchantId))) {
    standing.set(merchantId, await lookup(merchantId));
  }
  return campaigns.filter((c) => {
    const merchant = standing.get(c.merchantId);
    if (!merchant) return false;
    if (merchant.verified && !merchant.suspended) return true;
    return Boolean(user?.id && merchant.ownerId === user.id);
  });
}

export function createCampaignRoutes(ctx) {
  const { db } = ctx;
  return {
    "GET /campaigns": async (_b, params) => {
      if (!db.store) return { campaigns: db.campaigns };
      return { campaigns: await visibleCampaigns(ctx, params, await db.store.listCampaigns()) };
    },

    "GET /placements": async () => {
      if (!db.store) return { placements: [DEMO_PLACEMENT] };
      return { placements: await db.store.listPlacements() };
    },

    "POST /campaigns": async (body, params) => {
      await requireSignedIn(ctx, params);
      const ownerId = await requireCampaignOwner(ctx, params, body.merchantId);
      const campaign = await pricedDraft(db, body);
      if (db.campaigns.some((c) => c.id === campaign.id)) throw new CampaignError("campaign id already exists");
      const conflict = findConflict(campaign, db.campaigns);
      if (conflict) return { error: "placement_conflict", conflictWith: conflict.id };
      await db.store.saveCampaign(campaign, { ownerId });
      db.campaigns = [...db.campaigns, campaign];
      return { campaign };
    },

    "POST /campaigns/:id/request-payment": transition(ctx, (c) => requestPayment(c)),
    "POST /campaigns/:id/pay": refusePayment,
    // Server clock only: a body `now` would let an owner start a paid slot early (M2).
    "POST /campaigns/:id/tick": transition(ctx, (c) => tick(c)),
    "POST /campaigns/:id/pause": transition(ctx, (c) => pause(c), { stopsAd: true }),
    "POST /campaigns/:id/resume": transition(ctx, (c) => resume(c)),
    "POST /campaigns/:id/cancel": transition(ctx, (c) => cancel(c), { stopsAd: true }),

    "GET /placements/:id/servable": async (_b, p) => {
      const now = new Date().toISOString();
      const campaign = servableCampaign(db.campaigns, p.id, now);
      return { servable: Boolean(campaign), campaign: campaign ?? null };
    },
  };
}
