/** Walk-in houses: read for visitors, profile and listing edits for the verified owner. */

import { LEVELS, requireLevel, AccessError, safeHouseSiteUrl } from "../entitlement.mjs";
import { canEditHouse, validateHouseProfile, checkFeaturedListings } from "../house-authority.mjs";
import { visibleListings } from "../listing-display.mjs";
import { houseEditContext } from "./guards.mjs";
import { newOffering, offeringPatch, refuseListing } from "./offering-input.mjs";
import { readMe } from "./me.mjs";
import { clientKey } from "../client-limiter.mjs";
import { siteFramingOf } from "./site-framing-context.mjs";
import { isOwnProduct } from "../own-products.mjs";
import { guardedBy } from "./deed-authority.mjs";

export { ListingInputError } from "./offering-input.mjs";

/**
 * `display` with featured ids narrowed to `allowedIds` (a new object; input untouched).
 * Ids stored before P1 may point at another house's listings; nobody sees those.
 */
export function ownFeaturedIds(display, allowedIds) {
  const featured = display?.featuredListingIds;
  if (!featured) return display;
  const allowed = new Set(allowedIds);
  return { ...display, featuredListingIds: featured.filter((id) => allowed.has(id)) };
}

/**
 * What this caller sees of a house. Editors see every listing (inactive ones
 * flagged); visitors see active listings only. Featured ids are narrowed to
 * the listings this caller sees. `published` stays internal.
 */
function houseView({ published: _published, ...house }, profile, canEdit) {
  const listings = canEdit ? house.listings : visibleListings(house.listings);
  const display = ownFeaturedIds(profile.display, listings.map((l) => l.id));
  return { ...house, listings, profile: { ...profile, display } };
}

export function createHouseRoutes(ctx) {
  const { db } = ctx;
  return {
    "GET /houses/:propertyId": async (_b, params) => {
      const me = await readMe(ctx, params);
      requireLevel(me.level, LEVELS.BROWSE);
      const edit = await houseEditContext(ctx, params, params.propertyId);
      const house = edit.house;
      const canEdit = canEditHouse(edit);
      // An unpublished house does not exist for anyone who may not edit it.
      if (!house || (!house.published && !canEdit)) return { error: "unknown_house" };
      const view = houseView(house, await db.store.getHouseProfile(house.propertyId), canEdit);
      // Reject mismatched listing/app ids instead of falling back.
      if (params.listing && !view.listings.some((l) => l.id === params.listing)) {
        return { error: "listing_mismatch", propertyId: house.propertyId };
      }
      if (params.app && params.app !== house.ownerId) {
        return { error: "app_mismatch", propertyId: house.propertyId };
      }
      const owner = house.merchantId ? await db.store.getMerchant(house.merchantId) : null;
      const { profile, ...shown } = view;
      return {
        house: {
          ...shown, merchantName: owner?.name ?? null, merchantVerified: owner?.verified ?? false,
          nervixpayConfirmed: await db.store.nervixpayConfirmed(owner?.id), ownProduct: isOwnProduct(owner?.id), profile,
        },
        canEdit,
        demo: false,
      };
    },

    // Whether the house's app or website lets other pages show it. Only addresses stored for a house are ever fetched.
    "GET /houses/:propertyId/site": async (_b, params) => {
      requireLevel((await readMe(ctx, params)).level, LEVELS.BROWSE);
      if (params.kind !== "app" && params.kind !== "website") return { error: "unknown_site" };
      const edit = await houseEditContext(ctx, params, params.propertyId);
      const house = edit.house;
      if (!house || (!house.published && !canEditHouse(edit))) return { error: "unknown_house" };
      const profile = await db.store.getHouseProfile(house.propertyId);
      const appUrl = profile.display?.showApp === false ? null : house.appUrl;
      const url = safeHouseSiteUrl(params.kind === "app" ? appUrl : profile.websiteUrl);
      if (!url) return { error: "unknown_site" };
      const framing = siteFramingOf(ctx);
      framing.limit(clientKey(params));
      return { url, framing: await framing.check(url) };
    },

    // Live edits of a verified owner's house (authorizeHouseEdit, never the draft authority: T7).
    "PATCH /houses/:propertyId/profile": guardedBy(ctx, "authorizeHouseEdit", async (body, _params, edit) => {
      const patch = validateHouseProfile(body);
      checkFeaturedListings(patch.display, edit.house.listings.map((l) => l.id));
      const profile = await db.store.saveHouseProfile(edit.house.propertyId, patch, edit.user.id);
      await db.store.addAudit({ actorId: edit.user.id, action: "house.profile", subject: edit.house.propertyId, detail: { fields: Object.keys(patch) } });
      return { profile };
    }),

    "POST /houses/:propertyId/listings": guardedBy(ctx, "authorizeHouseEdit", async (body, _params, edit) => {
      if (!edit.house.builderId) refuseListing("no_catalogue");
      const made = newOffering(body, edit.house.builderId);
      if (made.error) refuseListing(made.error);
      await db.store.addOffering(made.offering);
      await db.store.addAudit({ actorId: edit.user.id, action: "house.listing.add", subject: edit.house.propertyId, detail: { listing: made.offering.id } });
      return { offering: made.offering };
    }),

    "PATCH /houses/:propertyId/listings/:listingId": guardedBy(ctx, "authorizeHouseEdit", async (body, params, edit) => {
      const { patch, error } = offeringPatch(body);
      if (error) refuseListing(error);
      const updated = await db.store.updateOffering({ offeringId: params.listingId, builderId: edit.house.builderId, patch });
      if (!updated) throw new AccessError("not your listing", "cross_owner");
      await db.store.addAudit({ actorId: edit.user.id, action: "house.listing.edit", subject: edit.house.propertyId, detail: { listing: params.listingId } });
      return { offering: updated };
    }),
  };
}
