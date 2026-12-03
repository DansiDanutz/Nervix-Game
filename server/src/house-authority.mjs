/**
 * Who may customise a merchant house.
 *
 * Authority comes only from trusted server records:
 *   - an authenticated user (session),
 *   - the existing eligibility level (entitlement.mjs, BUILD required),
 *   - a merchant record owned by that user, verified and not suspended,
 *   - a house bound to that same merchant and owner.
 * A subscription only raises the level; it never creates merchant authority.
 * Visitors are read-only. Nothing here trusts client-supplied owner ids.
 */

import { LEVELS, atLeast, AccessError, safeAppUrl } from "./entitlement.mjs";

const WELCOME_MAX = 280;
const FEATURED_MAX = 6;
const ID_MAX = 64;
const THEMES = Object.freeze(["salon", "workshop", "gallery", "cafe"]);
const HEX = /^#[0-9a-fA-F]{6}$/;
const MARKUP = /[<>]/;

export class HouseProfileError extends Error {
  constructor(message) {
    super(message);
    this.name = "HouseProfileError";
  }
}

function deny(message, code) {
  throw new AccessError(message, code);
}

function checkMerchant({ user, level, merchant }) {
  if (!user?.id) deny("sign in to edit", "unauthorized");
  if (!atLeast(level, LEVELS.BUILD)) deny("requires build eligibility", "insufficient_level");
  if (!merchant) deny("no merchant record for this account", "not_merchant");
  if (merchant.ownerId !== user.id) deny("not your merchant record", "cross_owner");
  if (!merchant.verified) deny("merchant is not verified", "unverified_merchant");
  if (merchant.suspended) deny("merchant is suspended", "suspended");
}

/** Throws AccessError unless the caller may edit this merchant's own records. */
export function authorizeMerchantEdit({ user, level, merchant }) {
  checkMerchant({ user, level, merchant });
  return true;
}

/** Throws AccessError unless the caller may customise this specific house. */
export function authorizeHouseEdit({ user, level, merchant, house }) {
  if (!user?.id) deny("sign in to edit", "unauthorized");
  if (!house) deny("unknown house", "unknown_house");
  checkMerchant({ user, level, merchant });
  if (house.ownerId !== user.id || house.merchantId !== merchant.id) {
    deny("not your house", "cross_owner");
  }
  return true;
}

/** The signed-in owner of this merchant record, whatever its standing (passport reads). */
export function authorizePassportRead({ user, merchant }) {
  if (!user?.id) deny("sign in first", "unauthorized");
  if (!merchant) deny("unknown merchant", "unknown_merchant");
  if (merchant.ownerId !== user.id) deny("not your merchant record", "cross_owner");
  return true;
}

/**
 * Building a Business Passport: build level, the owner, not suspended. The
 * merchant need not be verified yet: approving the passport is what verifies it.
 */
export function authorizePassportEdit({ user, level, merchant }) {
  if (!user?.id) deny("sign in first", "unauthorized");
  if (!atLeast(level, LEVELS.BUILD)) deny("requires build eligibility", "insufficient_level");
  authorizePassportRead({ user, merchant });
  if (merchant.suspended) deny("merchant is suspended", "suspended");
  return true;
}

export function authorizeFoundingClaim({ user, level }) {
  if (!user?.id) deny("sign in first", "unauthorized");
  if (user.foundingMerchant !== true || user.emailVerified !== true || !atLeast(level, LEVELS.BUILD)) {
    deny("founding merchant access requires an approved pilot account", "forbidden");
  }
}

/**
 * Opening a house (plan 2.2, T7, T22): everything authorizeHouseEdit needs,
 * plus either an active merchant membership (grace never counts) or a
 * founding grant matched to this owner's NervixPay account, plus the merchant's
 * approved Business Passport whose offer still qualifies now (`offer` is
 * offerQualifies' verdict on the listing row read for this call, not the
 * stored part) plus the house's plot (`placement`, M4: placementOf's verdict
 * on the house and its plot hold). Nothing here comes from the request body.
 */
export function authorizePublish({ user, level, merchant, house, membership, pilotBuild, passport, offer, placement }) {
  authorizeHouseEdit({ user, level, merchant, house });
  if (placement?.ok !== true) deny("hold a plot for this house first", placement?.code ?? "plot_required");
  if (membership?.build !== true && pilotBuild !== true && !user.foundingMerchant) {
    deny("an active merchant membership is required", "membership_required");
  }
  if (passport?.status !== "approved" || passport.merchantId !== merchant.id) deny("an approved Business Passport is required", "passport_required");
  if (membership?.build !== true && pilotBuild !== true) {
    deny("your Business Passport must use the NervixPay account approved for the pilot", "pilot_account_mismatch");
  }
  if (offer?.ok !== true) deny("the approved Business Passport's offer no longer qualifies", "passport_required");
  return true;
}

/**
 * Holding a plot (M4, plan 2.2): build level and the caller's own merchant in
 * good standing. A pending (unverified) merchant may hold: verification is
 * what publishing needs, not building.
 */
export function authorizePlotHold({ user, level, merchant }) {
  if (!user?.id) deny("sign in first", "unauthorized");
  if (!atLeast(level, LEVELS.BUILD)) deny("requires build eligibility", "insufficient_level");
  if (!merchant) deny("no merchant record for this account", "not_merchant");
  if (merchant.ownerId !== user.id) deny("not your merchant record", "cross_owner");
  if (merchant.suspended) deny("merchant is suspended", "suspended");
  return true;
}

/**
 * Editing a catalogue (builder and its listings; starting-version B1). A
 * verified merchant edits its own. A pending merchant whose owner has a
 * merchant membership (build level) edits it as a draft while its Business
 * Passport is not approved (none yet counts as incomplete), so the passport's
 * offer step has a real listing: approval is what verifies the merchant. A
 * draft is never on a live house: an unverified merchant's published house
 * needs verification first. `house` is the merchant's house, or null before a
 * plot is held; when given it must be the caller's, bound to this merchant.
 * Drafts stay hidden from everyone else (listVisibleBuilders, publiclyListed).
 */
export function authorizeCatalogueEdit({ user, level, merchant, house = null, passport = null }) {
  authorizePlotHold({ user, level, merchant });
  if (house && (house.ownerId !== user.id || house.merchantId !== merchant.id)) deny("not your house", "cross_owner");
  if (merchant.verified) return true;
  if (house?.published) deny("merchant is not verified", "unverified_merchant");
  if (passport?.status === "approved") deny("merchant is not verified", "unverified_merchant");
  return true;
}

/**
 * Editing a house's draft (M4, plan 2.2): what a plot hold needs, on the
 * caller's own house bound to that merchant. Never a live house (T7): an
 * open house is edited through authorizeHouseEdit, which needs verification.
 */
export function authorizeDraftEdit({ user, level, merchant, house }) {
  if (!user?.id) deny("sign in to edit", "unauthorized");
  if (!house) deny("unknown house", "unknown_house");
  authorizePlotHold({ user, level, merchant });
  if (house.ownerId !== user.id || house.merchantId !== merchant.id) deny("not your house", "cross_owner");
  if (house.stage === "open") deny("an open house is edited live, not as a draft", "house_open");
  return true;
}

/**
 * Closing a house (M4 review R3): only ownership. The signed-in owner of the
 * merchant record bound to this house may always close it, whatever their
 * level, verification, membership, passport or offer: closing only takes a
 * house off the street, so it never needs what opening needs.
 */
export function authorizeHouseClose({ user, merchant, house }) {
  if (!user?.id) deny("sign in first", "unauthorized");
  if (!house) deny("unknown house", "unknown_house");
  if (!merchant) deny("no merchant record for this account", "not_merchant");
  if (merchant.ownerId !== user.id || house.ownerId !== user.id || house.merchantId !== merchant.id) deny("not your house", "cross_owner");
  return true;
}

/** Non-throwing form, used to tell the client whether to show edit controls. */
export function canEditHouse(args) {
  try {
    return authorizeHouseEdit(args);
  } catch (error) {
    if (error instanceof AccessError) return false;
    throw error;
  }
}

function cleanText(raw, max, field) {
  const text = String(raw).trim();
  if (text.length > max) throw new HouseProfileError(`${field} exceeds ${max} characters`);
  if (MARKUP.test(text)) throw new HouseProfileError(`${field} must be plain text`);
  return text;
}

function cleanDecor(raw) {
  if (typeof raw !== "object" || raw === null) throw new HouseProfileError("decor must be an object");
  const decor = {};
  if (raw.theme !== undefined) {
    if (!THEMES.includes(raw.theme)) throw new HouseProfileError(`decor.theme must be one of ${THEMES.join(", ")}`);
    decor.theme = raw.theme;
  }
  if (raw.accent !== undefined) {
    if (typeof raw.accent !== "string" || !HEX.test(raw.accent)) throw new HouseProfileError("decor.accent must be #rrggbb");
    decor.accent = raw.accent.toLowerCase();
  }
  if (raw.banner !== undefined) decor.banner = Boolean(raw.banner);
  return decor;
}

function cleanDisplay(raw) {
  if (typeof raw !== "object" || raw === null) throw new HouseProfileError("display must be an object");
  const display = {};
  if (raw.featuredListingIds !== undefined) {
    const ids = raw.featuredListingIds;
    if (!Array.isArray(ids) || ids.length > FEATURED_MAX) throw new HouseProfileError(`at most ${FEATURED_MAX} featured listings`);
    display.featuredListingIds = ids.map((id) => cleanText(id, ID_MAX, "listing id"));
  }
  if (raw.showApp !== undefined) display.showApp = Boolean(raw.showApp);
  return display;
}

/** Whitelists and bounds the editable profile. Unknown fields are dropped. */
export function validateHouseProfile(body) {
  const profile = {};
  // null clears the welcome; String(null) used to store the literal "null".
  if (body.welcome !== undefined) profile.welcome = body.welcome === null ? null : cleanText(body.welcome, WELCOME_MAX, "welcome");
  if (body.decor !== undefined) profile.decor = cleanDecor(body.decor);
  if (body.display !== undefined) profile.display = cleanDisplay(body.display);
  if (body.websiteUrl !== undefined) {
    const safe = body.websiteUrl === null ? null : safeAppUrl(body.websiteUrl);
    if (body.websiteUrl !== null && !safe) throw new HouseProfileError("websiteUrl must be a public https url");
    profile.websiteUrl = safe;
  }
  return profile;
}

/** Throws HouseProfileError unless every featured id is one of this house's own listings. */
export function checkFeaturedListings(display, ownListingIds) {
  const featured = display?.featuredListingIds;
  if (!featured) return true;
  const own = new Set(ownListingIds);
  const foreign = featured.filter((id) => !own.has(id));
  if (foreign.length) throw new HouseProfileError("featured listings must belong to this house");
  return true;
}
