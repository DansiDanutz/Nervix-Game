/**
 * Business Passport state machine, pure (M14-lite, plan section 7A). No I/O.
 *
 * A passport has three parts, each recorded only by the server after its own
 * check (passport-checks.mjs): a confirmed NervixPay account, a verified
 * website and one real offer. The status follows the parts:
 *
 *   incomplete --all parts pass--> ready --admin approve--> approved
 *        ^                           |  \--admin reject--> rejected
 *        +------a part fails---------+                        |
 *   approved --a part fails (re-check) or suspension--> revoked
 *   revoked  --all parts pass again--> ready (back in the admin queue)
 *   rejected --the owner's own check with all parts passing, once a part
 *              input changed or the resubmit cooldown passed--> ready
 *
 * Nothing here reads a status, decider or verdict from a request: callers pass
 * part inputs (ids, origin, token) and the server's check results, and the
 * patch functions return the only fields a store may write.
 */

import { createHash, randomBytes } from "node:crypto";

export const PASSPORT_STATUSES = Object.freeze(["incomplete", "ready", "approved", "rejected", "revoked"]);
export const PART_KINDS = Object.freeze(["nervixpay", "website", "offer"]);
export const WEBSITE_METHODS = Object.freeze(["dns_txt", "meta_tag"]);
/** Why a passport was revoked: the owner changed a part, a check failed, the offer listing stopped qualifying, or suspension. */
export const REVOKE_CAUSES = Object.freeze(["owner_edit", "check_failed", "offer_withdrawn", "suspension"]);

const TOKEN_BYTES = 16;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const REASON_MAX = 500;
const MARKUP = /[<>]/;
const CONFLICT = 409;
const BAD_REQUEST = 400;

/** A refused passport action: `code` is the API error, `status` its HTTP status. */
export class PassportError extends Error {
  constructor(code, status = CONFLICT, message = code) {
    super(message);
    this.name = "PassportError";
    this.code = code;
    this.status = status;
  }
}

const refuse = (code, status = CONFLICT, message = code) => {
  throw new PassportError(code, status, message);
};

const iso = (ms) => new Date(ms).toISOString();

/** A new random per-passport website token (32 hex characters). */
export const newWebsiteToken = () => randomBytes(TOKEN_BYTES).toString("hex");

/** The passport a merchant has before any part is set. */
export function emptyPassport({ merchantId, ownerId, websiteToken }) {
  return Object.freeze({
    merchantId, ownerId, websiteToken,
    nervixpayMerchantId: null, nervixpayCheckedAt: null,
    websiteOrigin: null, websiteMethod: null, websiteVerifiedAt: null,
    offerListingId: null, offerCheckedAt: null,
    status: "incomplete", decidedBy: null, decidedAt: null, rejectReason: null, rejectedVersion: null, revokeCause: null, lastCheckedAt: null,
  });
}

/** Which parts the server has confirmed. */
export function passportParts(p) {
  return Object.freeze({
    nervixpay: Boolean(p?.nervixpayMerchantId && p.nervixpayCheckedAt),
    website: Boolean(p?.websiteOrigin && p.websiteVerifiedAt && WEBSITE_METHODS.includes(p.websiteMethod)),
    offer: Boolean(p?.offerListingId && p.offerCheckedAt),
  });
}

const allParts = (parts) => PART_KINDS.every((k) => parts[k] === true);

/**
 * The status after the parts changed. `resubmit` marks the owner's own check
 * (the only way out of rejected); `allowResubmit` is the config switch for it.
 */
export function statusAfterParts(status, parts, { resubmit = false, allowResubmit = true } = {}) {
  const complete = allParts(parts);
  switch (status) {
    case "incomplete":
    case "ready":
      return complete ? "ready" : "incomplete";
    case "approved":
      return complete ? "approved" : "revoked";
    case "revoked":
      return complete ? "ready" : "revoked";
    case "rejected":
      return complete && resubmit && allowResubmit ? "ready" : "rejected";
    default:
      throw new Error(`unknown passport status ${status}`);
  }
}

/** Suspending the merchant pulls a passport out of the queue or off the street. */
export const statusAfterSuspension = (status) => (status === "approved" || status === "ready" ? "revoked" : status);

/**
 * The status fields for a move to `next`. A rejected passport that is
 * resubmitted starts over (the old decision no longer applies); a move into
 * revoked records `cause`, and a move out of it clears the cause.
 */
function withStatus(current, next, cause) {
  const cleared = current.status === "rejected" && next !== "rejected"
    ? { decidedBy: null, decidedAt: null, rejectReason: null, rejectedVersion: null }
    : {};
  const why = next === "revoked" && current.status !== "revoked" ? { revokeCause: cause }
    : next !== "revoked" && current.status === "revoked" ? { revokeCause: null } : {};
  return { status: next, ...cleared, ...why };
}

/** The patch suspension writes, or null when the passport is neither approved nor queued. */
export function suspensionPatch(current) {
  const status = statusAfterSuspension(current.status);
  return status === current.status ? null : Object.freeze({ status, revokeCause: "suspension" });
}

const INPUT_FIELDS = Object.freeze(["nervixpayMerchantId", "websiteOrigin", "websiteToken", "offerListingId"]);

/** The part fields an edit may write. A status, decider or verdict outside these is dropped. */
const EDITABLE = Object.freeze([
  "nervixpayMerchantId", "nervixpayCheckedAt", "websiteOrigin", "websiteToken", "websiteMethod",
  "websiteVerifiedAt", "offerListingId", "offerCheckedAt",
]);

/**
 * The patch for a part edit: the whitelisted fields plus the recomputed
 * status. `options.cause` names a revocation that is not the owner's own edit.
 */
export function editPatch(current, fields, options = {}) {
  const picked = Object.fromEntries(EDITABLE.filter((k) => fields[k] !== undefined).map((k) => [k, fields[k]]));
  const computed = statusAfterParts(current.status, passportParts({ ...current, ...picked }), options);
  // An approved passport was approved for these exact inputs: a new account, site or offer needs a new decision.
  const inputChanged = INPUT_FIELDS.some((k) => picked[k] !== undefined && picked[k] !== current[k]);
  const next = current.status === "approved" && inputChanged ? "revoked" : computed;
  const cause = inputChanged ? "owner_edit" : (options.cause ?? "check_failed");
  return Object.freeze({ ...picked, ...withStatus(current, next, cause) });
}

const INPUT_OF = Object.freeze({ nervixpay: "nervixpayMerchantId", website: "websiteOrigin", offer: "offerListingId" });

function verdict(kind, current, result) {
  if (!current[INPUT_OF[kind]]) return { kind, ok: false, detail: { reason: "missing" } };
  if (!result) return { kind, ok: false, detail: { reason: "not_checked" } };
  if (result.ok !== true) return { kind, ok: false, detail: result.detail ?? { reason: "failed" } };
  if (kind === "website" && !WEBSITE_METHODS.includes(result.method)) return { kind, ok: false, detail: { reason: "unknown_method" } };
  const detail = kind === "website" ? { method: result.method, ...(result.detail ?? {}) } : (result.detail ?? null);
  return { kind, ok: true, method: result.method, detail };
}

/**
 * The patch and check rows for one run of the three checks. `inputs` are the
 * part inputs the checks ran against; if the stored ones changed meanwhile
 * the verdicts are stale and the run is refused.
 */
export function applyChecks(current, { inputs, results = {}, now, resubmit = false, allowResubmit = true, cooldownMs = 0 }) {
  if (INPUT_FIELDS.some((k) => (inputs?.[k] ?? null) !== (current[k] ?? null))) {
    refuse("passport_changed", CONFLICT, "the passport changed while it was being checked; check again");
  }
  const verdicts = PART_KINDS.map((kind) => verdict(kind, current, results[kind]));
  const [nervixpay, website, offer] = verdicts;
  const at = iso(now);
  const parts = {
    nervixpayCheckedAt: nervixpay.ok ? at : null,
    websiteVerifiedAt: website.ok ? at : null,
    websiteMethod: website.ok ? website.method : null,
    offerCheckedAt: offer.ok ? at : null,
  };
  const held = !mayResubmit(current, { now, cooldownMs });
  const next = statusAfterParts(current.status, passportParts({ ...current, ...parts }), { resubmit: resubmit && !held, allowResubmit });
  const patch = Object.freeze({ ...parts, lastCheckedAt: at, ...withStatus(current, next, "check_failed") });
  const checks = Object.freeze(verdicts.map((v) => Object.freeze({ kind: v.kind, result: v.ok ? "pass" : "fail", detail: v.detail })));
  return Object.freeze({ patch, checks });
}

/**
 * The version of a passport's part inputs (sha256 hex): the admin queue shows
 * it and a decision sends it back, so a decision applies only to the inputs
 * the admin reviewed. Verdict timestamps are not part of it (a re-check of the
 * same inputs keeps the version); the token goes in hashed, never shown.
 * The business name (the merchant's name, `merchantName`) is part of it too:
 * approval locks that name as the shop's (B4), so a rename after the admin
 * read the queue makes that review stale.
 */
export function passportVersion(p) {
  const inputs = [...INPUT_FIELDS.map((k) => p?.[k] ?? null), p?.merchantName ?? null];
  return createHash("sha256").update(JSON.stringify(inputs)).digest("hex");
}

/**
 * Whether a rejected passport may go back to the queue: only once a part
 * input changed since the rejection or `cooldownMs` passed since it was
 * decided. Anything not rejected is never held.
 */
export function mayResubmit(current, { now, cooldownMs = 0 }) {
  if (current?.status !== "rejected") return true;
  if (passportVersion(current) !== current.rejectedVersion) return true;
  const decided = Date.parse(current.decidedAt ?? "");
  return !Number.isFinite(decided) || now - decided >= cooldownMs;
}

function requireDecider(adminId) {
  if (typeof adminId !== "string" || adminId === "") throw new Error("a decider (admin id) is required");
}

function requireReviewed(current, version) {
  if (typeof version !== "string" || version === "") refuse("version_required", BAD_REQUEST, "send the version of the passport you reviewed");
  if (version !== passportVersion(current)) refuse("review_stale", CONFLICT, "the passport changed since you reviewed it; reload the queue");
}

/** Admin approval: only a ready passport with every part confirmed, exactly as the admin reviewed it. */
export function approvePatch(current, { adminId, now, version }) {
  requireDecider(adminId);
  if (current?.status !== "ready" || !allParts(passportParts(current))) refuse("not_ready", CONFLICT, "only a ready passport can be approved");
  requireReviewed(current, version);
  return Object.freeze({ status: "approved", decidedBy: adminId, decidedAt: iso(now), rejectReason: null });
}

/** Admin rejection of a ready passport as reviewed, with a plain-text reason. */
export function rejectPatch(current, { adminId, reason, now, version }) {
  requireDecider(adminId);
  if (current?.status !== "ready") refuse("not_ready", CONFLICT, "only a ready passport can be rejected");
  requireReviewed(current, version);
  return Object.freeze({
    status: "rejected", decidedBy: adminId, decidedAt: iso(now), rejectReason: cleanRejectReason(reason), rejectedVersion: passportVersion(current),
  });
}

export function cleanRejectReason(raw) {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || text.length > REASON_MAX || MARKUP.test(text)) {
    refuse("invalid_reason", BAD_REQUEST, `reason must be plain text, 1 to ${REASON_MAX} characters`);
  }
  return text;
}

function cleanId(raw, code, label) {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!ID_PATTERN.test(text)) refuse(code, BAD_REQUEST, `${label} must be 1 to 64 letters, digits, _ or -`);
  return text;
}

export const cleanNervixpayId = (raw) => cleanId(raw, "invalid_nervixpay_id", "nervixpayMerchantId");
export const cleanListingId = (raw) => cleanId(raw, "invalid_listing_id", "listingId");

/** How the merchant proves the website: a DNS TXT record or a homepage meta tag. Null before an origin is set. */
export function websiteInstructions(origin, token) {
  if (!origin || !token) return null;
  const host = new URL(origin).hostname;
  return Object.freeze({
    dnsTxt: Object.freeze({ name: `_nervix.${host}`, value: `nervix-verify=${token}` }),
    metaTag: `<meta name="nervix-verify" content="${token}">`,
  });
}

/** What a caller sees: the owner gets the token and instructions; an admin never sees the token. */
export function passportView(p, { forOwner }) {
  const view = {
    merchantId: p.merchantId,
    status: p.status,
    parts: passportParts(p),
    nervixpayMerchantId: p.nervixpayMerchantId,
    nervixpayCheckedAt: p.nervixpayCheckedAt,
    websiteOrigin: p.websiteOrigin,
    websiteMethod: p.websiteMethod,
    websiteVerifiedAt: p.websiteVerifiedAt,
    offerListingId: p.offerListingId,
    offerCheckedAt: p.offerCheckedAt,
    decidedBy: p.decidedBy,
    decidedAt: p.decidedAt,
    rejectReason: p.rejectReason,
    revokeCause: p.status === "revoked" ? (p.revokeCause ?? null) : null,
    lastCheckedAt: p.lastCheckedAt,
  };
  if (!forOwner) return Object.freeze({ ...view, version: passportVersion(p) });
  return Object.freeze({ ...view, websiteToken: p.websiteToken, instructions: websiteInstructions(p.websiteOrigin, p.websiteToken) });
}
