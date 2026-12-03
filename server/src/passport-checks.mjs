/**
 * Business Passport checks (plan section 7A): the server runs each part's
 * check, then writes the verdicts under the passport's row lock.
 *
 * - NervixPay: the account adapter (passport-nervixpay.mjs) confirms the id.
 * - Website: DNS TXT, then the SSRF-guarded homepage meta tag (passport-fetch.mjs).
 * - Offer: the named listing must be this merchant's own (its catalogue bound
 *   to the merchant and owned by the merchant's owner), active, priced above
 *   zero, and described (config offerNeedsDescription, until M7 photos).
 *
 * Network calls run before the transaction; applyChecks (passport.mjs) refuses
 * the verdicts if the passport's inputs changed in the meantime.
 *
 * `deps`: { store, accounts, website, config, now }.
 */

import { applyChecks, approvePatch, editPatch, passportVersion, suspensionPatch } from "./passport.mjs";
import { verifyWebsite } from "./passport-fetch.mjs";

const HOUR_MS = 3_600_000;
const SYSTEM = "system";

/** Whether a listing (from store.getMerchantOffer, null when not this merchant's) counts as the real offer. */
export function offerQualifies(listing, { offerNeedsDescription = true } = {}) {
  if (!listing) return { ok: false, detail: { reason: "not_found" } };
  if (listing.active !== true) return { ok: false, detail: { reason: "inactive" } };
  if (!Number.isSafeInteger(listing.priceMinor) || listing.priceMinor <= 0 || !listing.currency) return { ok: false, detail: { reason: "no_price" } };
  if (offerNeedsDescription && !String(listing.description ?? "").trim()) return { ok: false, detail: { reason: "no_description" } };
  return { ok: true, detail: { priceMinor: listing.priceMinor, currency: listing.currency } };
}

/** The part inputs a run checks (applyChecks compares them with the stored ones). */
const inputsOf = (p) => Object.freeze({
  nervixpayMerchantId: p.nervixpayMerchantId, websiteOrigin: p.websiteOrigin, websiteToken: p.websiteToken, offerListingId: p.offerListingId,
});

/** Runs the three checks for `passport` (no writes). */
export async function runPassportChecks(passport, { store, accounts, website, config }) {
  const [nervixpay, site, offer] = await Promise.all([
    passport.nervixpayMerchantId ? accounts.lookup(passport.nervixpayMerchantId, passport.ownerId) : null,
    passport.websiteOrigin ? verifyWebsite({ origin: passport.websiteOrigin, token: passport.websiteToken }, website) : null,
    passport.offerListingId ? store.getMerchantOffer(passport.merchantId, passport.offerListingId).then((l) => offerQualifies(l, config)) : null,
  ]);
  return Object.freeze({ inputs: inputsOf(passport), results: Object.freeze({ nervixpay, website: site, offer }) });
}

/** applyChecks, plus self-approval when config.autoApprove is on (default off: approval is manual). */
function decideChecks(current, run, { config, now, resubmit, actorId }) {
  const cooldownMs = config.resubmitCooldownHours * HOUR_MS;
  const { patch, checks } = applyChecks(current, { ...run, now, resubmit, allowResubmit: config.allowResubmit, cooldownMs });
  const after = { ...current, ...patch };
  const autoApprove = config.autoApprove && after.status === "ready";
  const finalPatch = autoApprove ? { ...patch, ...approvePatch(after, { adminId: SYSTEM, now, version: passportVersion(after) }) } : patch;
  const status = finalPatch.status;
  const action = status === current.status ? "passport.check" : `passport.${status === "revoked" ? "revoke" : "status"}`;
  return {
    patch: finalPatch,
    checks,
    verifyMerchant: autoApprove,
    audit: { actorId, action, detail: { by: actorId ?? SYSTEM, from: current.status, to: status, results: checks.map((c) => `${c.kind}:${c.result}`) } },
  };
}

/**
 * Checks one passport and stores the verdicts. `resubmit` is true only for the
 * owner's own check (the only way out of rejected). Returns the stored passport.
 */
export async function checkPassport(merchantId, deps, { resubmit = false, actorId = null } = {}) {
  const current = await deps.store.getPassport(merchantId);
  if (!current) return null;
  const run = await runPassportChecks(current, deps);
  const now = deps.now();
  return deps.store.savePassport(merchantId, (locked) => decideChecks(locked, run, { config: deps.config, now, resubmit, actorId }));
}

/** The nightly re-check: every approved passport not checked within recheckHours; a failed part revokes. */
export async function recheckDuePassports(deps, { limit } = {}) {
  const before = new Date(deps.now() - deps.config.recheckHours * HOUR_MS).toISOString();
  const due = await deps.store.listPassportsDue(before, limit);
  const outcomes = [];
  for (const merchantId of due) {
    try {
      const after = await checkPassport(merchantId, deps); // audited with no actor (audit_events.actor_id is a user)
      outcomes.push({ merchantId, status: after?.status ?? null });
    } catch (error) {
      // One bad passport must not stop the run; the next run retries it.
      outcomes.push({ merchantId, status: null, error: error?.code ?? "check_failed" });
    }
  }
  return outcomes;
}

/** Suspending a merchant revokes its approved or queued passport (plan 7A). Null when it has none. */
export async function revokeForSuspension(merchantId, { store }, actorId) {
  if (!(await store.getPassport(merchantId))) return null;
  return store.savePassport(merchantId, (current) => {
    const patch = suspensionPatch(current);
    if (!patch) return null;
    return { patch, audit: { actorId, action: "passport.revoke", detail: { from: current.status, to: patch.status, cause: "suspension" } } };
  });
}

/**
 * A listing edit: if this listing is a passport's offer and no longer
 * qualifies, the offer part fails at once (approved -> revoked, ready ->
 * incomplete) instead of waiting for the re-check. Returns the passports changed.
 */
export async function recheckOfferListing(listingId, { store, config }, actorId) {
  const changed = [];
  for (const merchantId of await store.listPassportsByOffer(listingId)) {
    const verdict = offerQualifies(await store.getMerchantOffer(merchantId, listingId), config);
    if (verdict.ok) continue;
    changed.push(await store.savePassport(merchantId, (current) => {
      if (current.offerListingId !== listingId || !current.offerCheckedAt) return null;
      const patch = editPatch(current, { offerCheckedAt: null }, { cause: "offer_withdrawn" });
      return {
        patch,
        checks: [{ kind: "offer", result: "fail", detail: verdict.detail }],
        audit: { actorId, action: patch.status === "revoked" ? "passport.revoke" : "passport.check", detail: { from: current.status, to: patch.status, cause: "offer_withdrawn" } },
      };
    }));
  }
  return changed;
}
