/** OpenPoker builder catalogues and their offerings. */

import { LEVELS, requireLevel, safeHouseSiteUrl, AccessError } from "../entitlement.mjs";
import { authorizeCatalogueEdit, authorizePlotHold } from "../house-authority.mjs";
import { houseOfBuilder, houseOfOwner, bindBuilderMerchant, builderMerchantId, listVisibleBuilders } from "../store/houses.mjs";
import { caller, requireStore } from "./guards.mjs";
import { newOffering, offeringPatch, refuseListing } from "./offering-input.mjs";
import { readMe } from "./me.mjs";
import { recheckOfferListing } from "../passport-checks.mjs";
import { passportDepsOf } from "./passport-context.mjs";

const BUILDER_ID_SUFFIX = 8;
const NAME_MAX = 80;

/**
 * The caller's catalogue authority (B1, authorizeCatalogueEdit): the merchant
 * a catalogue binds to, its house if one stands, and its passport (a pending
 * merchant drafts only while the passport is not approved). Trusted records only.
 */
async function catalogueAuthority(ctx, { user, level, merchant, house }) {
  const passport = merchant && !merchant.verified ? await ctx.db.store.getPassport(merchant.id) : null;
  authorizeCatalogueEdit({ user, level, merchant, house, passport });
}

/**
 * Caller must own this catalogue and may edit the merchant it is bound to
 * (authorizeCatalogueEdit): verified, or pending with a membership and the
 * passport not approved, never on a live house. The house is found through
 * the catalogue's merchant (017), so it is at most one; none before a plot is
 * held. Another merchant record of the same user grants nothing here.
 */
async function requireBuilderOwner(ctx, params, builderId) {
  requireStore(ctx);
  const { user, level } = await caller(ctx, params);
  const builder = await ctx.db.store.getBuilder(builderId);
  if (!builder) throw new AccessError("unknown catalogue", "not_found");
  const house = await houseOfBuilder(ctx.db.store, builderId);
  const boundId = house?.merchantId ?? await builderMerchantId(ctx.db.store, builderId);
  const merchants = await ctx.db.store.listMerchantsByOwner(user?.id);
  const merchant = merchants.find((m) => m.id === boundId) ?? merchants[0] ?? null;
  authorizePlotHold({ user, level, merchant }); // the precise denial first: who the caller is
  if (builder.ownerId !== user.id) throw new AccessError("not your catalogue", "cross_owner");
  await catalogueAuthority(ctx, { user, level, merchant, house });
  if (!boundId) throw new AccessError("this catalogue is not bound to a merchant", "unknown_house");
  if (merchant.id !== boundId) throw new AccessError("not your catalogue", "cross_owner");
  return { user, builder, house };
}

/**
 * The merchant a new catalogue binds to. With a house, only the house's own
 * merchant (a binding is permanent, so binding elsewhere would strand the
 * catalogue); the authority then denies it precisely if unusable. Without a
 * house, a verified one, else the first (a pending merchant drafts, B1).
 */
function catalogueMerchant(merchants, house) {
  if (house) {
    if (!house.merchantId) throw new AccessError("your house is not bound to a merchant", "unknown_house");
    return merchants.find((m) => m.id === house.merchantId) ?? null;
  }
  return merchants.find((m) => m.verified && !m.suspended) ?? merchants[0] ?? null;
}

export function createBuilderRoutes(ctx) {
  const { db } = ctx;
  return {
    "GET /builders": async (_b, params) => {
      const me = await readMe(ctx, params);
      requireLevel(me.level, LEVELS.BROWSE);
      // Only catalogues of published houses, plus the caller's own (drafts, unbound).
      const builders = await listVisibleBuilders(db.store, me.userId ?? null);
      const withOfferings = [];
      for (const b of builders) withOfferings.push({ ...b, offerings: await db.store.listOfferings(b.id) });
      return { builders: withOfferings, platform: "OpenPlayers", note: "OpenPlayers is an open platform; each builder owns their own catalogue." };
    },

    "POST /builders": async (body, params) => {
      requireStore(ctx);
      const me = await readMe(ctx, params);
      const { user, level } = await caller(ctx, params);
      const merchants = await db.store.listMerchantsByOwner(user?.id);
      const house = await houseOfOwner(db.store, user?.id);
      const merchant = catalogueMerchant(merchants, house);
      await catalogueAuthority(ctx, { user, level, merchant, house });
      const appUrl = body.appUrl ? safeHouseSiteUrl(body.appUrl) : null;
      if (body.appUrl && !appUrl) refuseListing("unsafe_app_url");
      const id = `bld_${me.userId.slice(-BUILDER_ID_SUFFIX)}`;
      await db.store.createBuilder({ id, ownerId: me.userId, name: String(body.name ?? "My studio").slice(0, NAME_MAX), appUrl });
      await bindBuilderMerchant(db.store, id, merchant.id);
      return { builder: await db.store.getBuilder(id) };
    },

    "POST /builders/:id/offerings": async (body, params) => {
      const { builder } = await requireBuilderOwner(ctx, params, params.id);
      const made = newOffering(body, builder.id);
      if (made.error) refuseListing(made.error);
      await db.store.addOffering(made.offering);
      return { offering: made.offering };
    },

    "PATCH /builders/:id/offerings/:offeringId": async (body, params) => {
      const { user } = await requireBuilderOwner(ctx, params, params.id);
      const { patch, error } = offeringPatch(body);
      if (error) refuseListing(error);
      // Bind to BOTH the listing and the builder: the offering must live in :id.
      const updated = await db.store.updateOffering({ offeringId: params.offeringId, builderId: params.id, patch });
      if (!updated) throw new AccessError("not your listing", "cross_owner");
      // A passport's offer that stops qualifying fails now, not at the next re-check.
      await recheckOfferListing(updated.id, passportDepsOf(ctx), user.id);
      return { offering: updated };
    },
  };
}
