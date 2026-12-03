/**
 * Business Passport routes (M14-lite, plan section 7A). Every one is
 * PUBLIC_DEMO_DISABLED (public-demo-policy.mjs), reads included.
 *
 * The client is untrusted: identity comes from the session; a body names only
 * a part input (nervixpayMerchantId, origin, listingId) or an admin's reject
 * reason. Each part is recorded only after the server's own check, and a
 * `status`, verdict or decider in any body is never read.
 *
 * Owner routes use authorizePassportRead / authorizePassportEdit
 * (house-authority.mjs): a pending, unverified merchant may build its
 * passport; admin routes use requireAdmin. Approval verifies the merchant.
 */

import { AccessError } from "../entitlement.mjs";
import { authorizePassportEdit, authorizePassportRead } from "../house-authority.mjs";
import {
  PASSPORT_STATUSES, PassportError, approvePatch, cleanListingId, cleanNervixpayId, editPatch, emptyPassport, mayResubmit,
  newWebsiteToken, passportView, rejectPatch, websiteInstructions,
} from "../passport.mjs";
import { normalizeOrigin } from "../passport-address.mjs";
import { checkPassport, offerQualifies } from "../passport-checks.mjs";
import { caller, requireAdmin, requireStore } from "./guards.mjs";
import { chooseMerchant } from "./businesses.mjs";
import { houseOfOwner } from "../store/houses.mjs";
import { setBusinessName } from "../store/passports.mjs";
import { cleanBusinessName, nameLockedError } from "../deed.mjs";
import { httpResponse } from "./http.mjs";
import { passportDepsOf } from "./passport-context.mjs";

const UNPROCESSABLE = 422;
const NOT_FOUND = 404;
const HOUR_MS = 3_600_000;
const iso = (ms) => new Date(ms).toISOString();

/** A PassportError becomes its own status; anything else goes to the dispatcher's mapping. */
const guarded = (handler) => async (body, params) => {
  try {
    return await handler(body ?? {}, params);
  } catch (error) {
    if (error instanceof PassportError) return httpResponse(error.status, { error: error.code, message: error.message });
    throw error;
  }
};

async function ownerContext(ctx, params, { edit }) {
  requireStore(ctx);
  const { user, level } = await caller(ctx, params);
  const merchant = await ctx.db.store.getMerchant(params.merchantId);
  if (edit) authorizePassportEdit({ user, level, merchant });
  else authorizePassportRead({ user, merchant });
  return { user, merchant, deps: passportDepsOf(ctx) };
}

/** savePassport for an owner edit: creates the row (with a random token) on first use. */
function saveEdit({ merchant, deps }, decide) {
  return deps.store.savePassport(merchant.id, decide, { create: { ownerId: merchant.ownerId, websiteToken: newWebsiteToken() } });
}

/** The merchant's own active listings, each with the server's offer verdict (the POST re-checks it). */
async function offersOf(deps, merchantId) {
  const listings = await deps.store.listMerchantOffers(merchantId);
  return listings.map((l) => {
    const verdict = offerQualifies(l, deps.config);
    return { id: l.id, name: l.name, priceMinor: l.priceMinor, currency: l.currency, eligible: verdict.ok, reason: verdict.ok ? null : verdict.detail.reason };
  });
}

const ownerView = async (deps, passport, merchant) => ({
  merchantId: passport.merchantId,
  // The business name is the merchant's name: the shop's name, shown to the admin, locked by approval (B4).
  businessName: merchant.name,
  passport: passportView(passport, { forOwner: true }),
  checks: await deps.store.listPassportChecks(passport.merchantId),
  offers: await offersOf(deps, passport.merchantId),
});

/** GET .../passport: the stored passport, or the empty one before any part is set. */
async function readOwnerPassport(deps, merchant) {
  const stored = await deps.store.getPassport(merchant.id);
  return ownerView(deps, stored ?? emptyPassport({ merchantId: merchant.id, ownerId: merchant.ownerId, websiteToken: null }), merchant);
}

function ownerRoutes(ctx) {
  return {
    "GET /merchants/:merchantId/passport": guarded(async (_b, params) => {
      const { merchant, deps } = await ownerContext(ctx, params, { edit: false });
      return readOwnerPassport(deps, merchant);
    }),

    // The caller's own merchant (the one its house is bound to, as provisioning picks it), so the panel needs no id.
    "GET /me/passport": guarded(async (_b, params) => {
      requireStore(ctx);
      const { user } = await caller(ctx, params);
      if (!user?.id) throw new AccessError("sign in first", "unauthorized");
      const bound = await houseOfOwner(ctx.db.store, user.id);
      const merchant = chooseMerchant(await ctx.db.store.listMerchantsByOwner(user.id), bound?.merchantId);
      if (!merchant) return httpResponse(NOT_FOUND, { error: "not_merchant", message: "you have no merchant record" });
      authorizePassportRead({ user, merchant });
      return readOwnerPassport(passportDepsOf(ctx), merchant);
    }),

    // The business name (B4): the shop's name, set by the owner before approval; approval locks it.
    "POST /merchants/:merchantId/passport/name": guarded(async (body, params) => {
      const owner = await ownerContext(ctx, params, { edit: true });
      const name = cleanBusinessName(body.businessName);
      const locked = () => {
        const refusal = nameLockedError(owner.merchant.name);
        return httpResponse(refusal.status, { ...refusal.detail, error: refusal.code, message: refusal.message });
      };
      if (owner.merchant.verified) return name === owner.merchant.name ? readOwnerPassport(owner.deps, owner.merchant) : locked();
      if (!(await setBusinessName(ctx.db.store, { merchantId: owner.merchant.id, name, actorId: owner.user.id }))) return locked();
      return readOwnerPassport(owner.deps, { ...owner.merchant, name });
    }),

    "POST /merchants/:merchantId/passport/nervixpay": guarded(async (body, params) => {
      const owner = await ownerContext(ctx, params, { edit: true });
      const id = cleanNervixpayId(body.nervixpayMerchantId);
      if (await owner.deps.store.nervixpayHeldElsewhere(id, owner.merchant.id)) {
        throw new PassportError("nervixpay_in_use", 409, "this NervixPay account is linked to another merchant");
      }
      owner.deps.limitNetwork(`passport:${owner.merchant.id}`);
      const found = await owner.deps.accounts.lookup(id, owner.user.emailVerified === true ? owner.user.id : null);
      if (!found.ok) return httpResponse(UNPROCESSABLE, { error: "nervixpay_not_found", detail: found.detail });
      const at = iso(owner.deps.now());
      const saved = await saveEdit(owner, (current) => ({
        patch: editPatch(current, { nervixpayMerchantId: id, nervixpayCheckedAt: at }),
        checks: [{ kind: "nervixpay", result: "pass", detail: found.detail }],
        audit: { actorId: owner.user.id, action: "passport.nervixpay", detail: { adapter: found.detail.adapter } },
      }));
      return ownerView(owner.deps, saved, owner.merchant);
    }),

    "POST /merchants/:merchantId/passport/website": guarded(async (body, params) => {
      const owner = await ownerContext(ctx, params, { edit: true });
      const origin = normalizeOrigin(body.origin);
      const saved = await saveEdit(owner, (current) => {
        if (current.websiteOrigin === origin) return null; // same site: keep its token and proof
        return {
          // A new site gets a new random token; the old proof no longer counts.
          patch: editPatch(current, { websiteOrigin: origin, websiteToken: newWebsiteToken(), websiteMethod: null, websiteVerifiedAt: null }),
          audit: { actorId: owner.user.id, action: "passport.website", detail: { origin } },
        };
      });
      return { origin, token: saved.websiteToken, instructions: websiteInstructions(origin, saved.websiteToken), ...(await ownerView(owner.deps, saved, owner.merchant)) };
    }),

    "POST /merchants/:merchantId/passport/offer": guarded(async (body, params) => {
      const owner = await ownerContext(ctx, params, { edit: true });
      const listingId = cleanListingId(body.listingId);
      const verdict = offerQualifies(await owner.deps.store.getMerchantOffer(owner.merchant.id, listingId), owner.deps.config);
      if (!verdict.ok) return httpResponse(UNPROCESSABLE, { error: "offer_not_eligible", reason: verdict.detail.reason });
      const at = iso(owner.deps.now());
      const saved = await saveEdit(owner, (current) => ({
        patch: editPatch(current, { offerListingId: listingId, offerCheckedAt: at }),
        checks: [{ kind: "offer", result: "pass", detail: verdict.detail }],
        audit: { actorId: owner.user.id, action: "passport.offer", detail: { listing: listingId } },
      }));
      return ownerView(owner.deps, saved, owner.merchant);
    }),

    "POST /merchants/:merchantId/passport/check": guarded(async (_b, params) => {
      const owner = await ownerContext(ctx, params, { edit: true });
      const current = await owner.deps.store.getPassport(owner.merchant.id);
      const cooldownMs = owner.deps.config.resubmitCooldownHours * HOUR_MS;
      if (current && !mayResubmit(current, { now: owner.deps.now(), cooldownMs })) {
        throw new PassportError("unchanged_since_rejection", 409,
          `nothing changed since the rejection; fix a part, or check again after ${new Date(Date.parse(current.decidedAt) + cooldownMs).toISOString()}`);
      }
      owner.deps.limitNetwork(`passport:${owner.merchant.id}`);
      const saved = await checkPassport(owner.merchant.id, owner.deps, { resubmit: true, actorId: owner.user.id });
      if (!saved) throw new PassportError("not_found", 404, "set a part of the passport first");
      return ownerView(owner.deps, saved, owner.merchant);
    }),
  };
}

/**
 * One admin queue row: the admin view plus what the admin needs to judge a
 * real business (name, the offer as listed, with the server's verdict now)
 * and nervixpayClaims, other passports naming the same account (existence is
 * proven, control is not: T27).
 */
function queueRow(p, config) {
  const offer = p.offer && {
    id: p.offer.id, name: p.offer.name, priceMinor: p.offer.priceMinor, currency: p.offer.currency,
    description: p.offer.description, eligible: offerQualifies(p.offer, config).ok,
  };
  return { ...passportView(p, { forOwner: false }), merchantName: p.merchantName, nervixpayClaims: p.nervixpayClaims, offer: offer ?? null };
}

function adminRoutes(ctx) {
  const decide = (makePatch, action) => guarded(async (body, params) => {
    const admin = await requireAdmin(ctx, params);
    const deps = passportDepsOf(ctx);
    const merchant = await deps.store.getMerchant(params.merchantId);
    if (!merchant) throw new AccessError("unknown merchant", "unknown_merchant");
    if (merchant.suspended && action === "passport.approve") throw new PassportError("suspended", 409, "a suspended merchant cannot be approved");
    const now = deps.now();
    const saved = await deps.store.savePassport(merchant.id, (current) => ({
      patch: makePatch(current, { adminId: admin.id, reason: body.reason, version: body.version, now }),
      verifyMerchant: action === "passport.approve",
      audit: { actorId: admin.id, action, detail: { from: current.status } },
    }));
    return { passport: passportView(saved, { forOwner: false }) };
  });

  return {
    "GET /admin/passports": guarded(async (_b, params) => {
      await requireAdmin(ctx, params);
      const status = params.status ?? "ready";
      if (!PASSPORT_STATUSES.includes(status)) throw new PassportError("invalid_status", 400, `status must be one of ${PASSPORT_STATUSES.join(", ")}`);
      const passports = await passportDepsOf(ctx).store.listPassports(status);
      const { config } = passportDepsOf(ctx);
      return { status, passports: passports.map((p) => queueRow(p, config)) };
    }),
    "POST /admin/passports/:merchantId/approve": decide((current, args) => approvePatch(current, args), "passport.approve"),
    "POST /admin/passports/:merchantId/reject": decide((current, args) => rejectPatch(current, args), "passport.reject"),
  };
}

export function createPassportRoutes(ctx) {
  return { ...ownerRoutes(ctx), ...adminRoutes(ctx) };
}
