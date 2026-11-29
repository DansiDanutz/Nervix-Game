/**
 * Pure rules for the Business Passport panel (M14-lite). No React, no DOM.
 *
 * Everything shown comes from the server: the status, which parts are
 * confirmed, the check rows and the offer verdicts. These functions only turn
 * that into words; they never decide that a part passed.
 */
import type { OwnerPassport, PartKind, Passport, PassportCheck, PassportOffer, RevokeCause } from "../net/api/passport";

export const STEPS: readonly PartKind[] = Object.freeze(["nervixpay", "website", "offer"]);

const CENTS = 100;
const REASON_MAX = 500;
const MARKUP = /[<>]/;
/** The server's business-name rule (POST .../passport/name): 2-60 characters of plain text. */
const BUSINESS_NAME = Object.freeze({ min: 2, max: 60 });
const LISTING_NAME_MAX = 80;
const LISTING_DESCRIPTION_MAX = 400;
/** A price the owner types: whole units with at most two decimals, a comma or a dot. */
const PRICE = /^\d{1,7}(?:[.,]\d{1,2})?$/;
const CURRENCY = /^[A-Z]{3}$/;

const DAY_FORMAT = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
const formatDay = (iso: string | null) => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? "" : DAY_FORMAT.format(ms);
};

/** The server's machine-readable refusal code (ApiError.code), read structurally so node tests need no bundler. */
const codeOf = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code;
  return error instanceof Error && typeof code === "string" ? code : null;
};

export type OverallTone = "todo" | "waiting" | "done" | "ended";

export interface OverallView {
  readonly label: string;
  readonly detail: string;
  readonly tone: OverallTone;
}

const REVOKED_WORDS: Readonly<Record<RevokeCause, string>> = Object.freeze({
  owner_edit: "You changed a part after approval. Run the check to send it back for review; your house cannot open until an admin approves it again.",
  check_failed: "A part no longer passes its check. Fix it and run the check to send it back for review.",
  offer_withdrawn: "Your offer listing no longer qualifies (hidden, free or without a description). Fix it or choose another offer, then run the check.",
  suspension: "Your merchant record was suspended. A reinstated merchant runs the check to send the passport back for review.",
});

/**
 * The TXT host as most DNS providers want it in their Host/Name field: the
 * part before the domain, which they append themselves (pasting the full
 * name there makes `_nervix.example.com.example.com`). A guess from the last
 * two labels; the panel shows the full name too.
 */
export function dnsHostShort(name: string): string {
  const labels = name.split(".");
  return labels.length > 2 ? labels.slice(0, -2).join(".") : name;
}

export const DNS_DELAY_HINT = "A new DNS record can take a few minutes, sometimes up to an hour, to appear. If the check fails at first, press Check again later.";

/** Shown before an owner changes a part of an approved passport (the server revokes it). */
export const EDIT_AFTER_APPROVAL_WARNING =
  "Changing this sends your passport back for review, and your house cannot open until an admin approves it again.";

/** Whether a part edit needs the owner's confirmation first (it would revoke an approved passport). */
export const editNeedsConfirm = (p: Passport) => p.status === "approved";

/** What the panel says about the server's passport status. */
export function overallView(p: Passport): OverallView {
  const view = (label: string, detail: string, tone: OverallTone) => Object.freeze({ label, detail, tone });
  switch (p.status) {
    case "ready":
      return view("Ready · waiting for approval", "Every part passed the server's check. An admin reviews each passport before a house opens.", "waiting");
    case "approved":
      return view("Approved", `Approved on ${formatDay(p.decidedAt)}. Your merchant record is verified.`, "done");
    case "rejected":
      return view("Rejected", `Reason: ${p.rejectReason ?? "none given"}. Fix it and run the check to send it back for review.`, "ended");
    case "revoked":
      return view("Revoked", REVOKED_WORDS[p.revokeCause ?? "check_failed"], "ended");
    default:
      return view("Incomplete", "Finish the three steps below. The server checks each one.", "todo");
  }
}

export type StepState = "todo" | "done" | "failed";

export interface StepView {
  readonly state: StepState;
  readonly detail: string;
}

const INPUT_OF: Readonly<Record<PartKind, keyof Passport>> = Object.freeze({
  nervixpay: "nervixpayMerchantId", website: "websiteOrigin", offer: "offerListingId",
});

const latestCheck = (checks: readonly PassportCheck[], kind: PartKind) => checks.find((c) => c.kind === kind) ?? null;

const WEBSITE_REASONS: Readonly<Record<string, string>> = Object.freeze({
  dns_txt_not_found: "No DNS TXT record was found.",
  token_mismatch: "The record or tag holds a different token.",
  private_address: "The site resolves to a private address, which is never fetched.",
  dns_failed: "The site's name did not resolve.",
  timeout: "The check timed out.",
  fetch_failed: "The homepage could not be fetched.",
  http_status: "The homepage did not answer 200 OK.",
  connect_mismatch: "The site's address changed during the check.",
  bad_redirect: "The homepage sent a broken redirect.",
  redirect_cross_origin: "The homepage redirects to another site.",
  too_many_redirects: "The homepage redirects too many times.",
  invalid_origin: "The address is not a public https:// site.",
});

const reasonWords = (reason: unknown) => (typeof reason === "string" && WEBSITE_REASONS[reason]) || null;

/** Why the website proof failed, from the server's check detail. */
export function websiteFailureText(detail: Readonly<Record<string, unknown>> | null): string {
  if (!detail) return "The website check failed.";
  const words = [...new Set([reasonWords(detail.dnsTxt), reasonWords(detail.metaTag), reasonWords(detail.reason)].filter(Boolean))];
  return words.length > 0 ? words.join(" ") : "The website check failed.";
}

const OFFER_REASONS: Readonly<Record<string, string>> = Object.freeze({
  not_found: "That listing is not one of yours.",
  inactive: "That listing is hidden.",
  no_price: "The listing needs a price above zero.",
  no_description: "The listing needs a description.",
});

export const offerReasonText = (reason: string | null) => (reason && OFFER_REASONS[reason]) || "That listing cannot be the offer.";

export const offerPriceLabel = (o: Pick<PassportOffer, "priceMinor" | "currency">) => `${(o.priceMinor / CENTS).toFixed(2)} ${o.currency}`;

function doneDetail(owner: OwnerPassport, kind: PartKind): string {
  const p = owner.passport;
  if (kind === "nervixpay") return `Connected: ${p.nervixpayMerchantId}`;
  if (kind === "website") {
    const how = p.websiteMethod === "meta_tag" ? "the homepage meta tag" : "a DNS TXT record";
    return `Verified by ${how}: ${p.websiteOrigin}`;
  }
  const offer = owner.offers.find((o) => o.id === p.offerListingId);
  return offer ? `${offer.name} · ${offerPriceLabel(offer)}` : `Listing ${p.offerListingId}`;
}

function failedDetail(kind: PartKind, c: PassportCheck): string {
  if (kind === "website") return websiteFailureText(c.detail);
  if (kind === "offer") return offerReasonText(typeof c.detail?.reason === "string" ? c.detail.reason : null);
  return "The NervixPay account could not be confirmed.";
}

const TODO: Readonly<Record<PartKind, string>> = Object.freeze({
  nervixpay: "Enter your NervixPay merchant id.",
  website: "Enter your website, add the token, then run the check.",
  offer: "Choose one of your listings as your first offer.",
});

/** One step's state: done only when the server's parts say so. */
export function stepView(owner: OwnerPassport, kind: PartKind): StepView {
  const p = owner.passport;
  if (p.parts[kind]) return Object.freeze({ state: "done", detail: doneDetail(owner, kind) });
  const last = latestCheck(owner.checks, kind);
  if (p[INPUT_OF[kind]] && last?.result === "fail") return Object.freeze({ state: "failed", detail: failedDetail(kind, last) });
  if (kind === "website" && p.websiteOrigin) return Object.freeze({ state: "todo", detail: "Add the token below, then run the check." });
  return Object.freeze({ state: "todo", detail: TODO[kind] });
}

/** The check needs a part to check; an approved passport is re-checked by the nightly job, not by the owner. */
export const canRunCheck = (p: Passport) =>
  p.status !== "approved" && Boolean(p.nervixpayMerchantId || p.websiteOrigin || p.offerListingId);

const REFUSALS: Readonly<Record<string, string>> = Object.freeze({
  unauthorized: "Sign in first.",
  insufficient_level: "Your account cannot build yet: a merchant membership and a finished profile are needed to start a passport.",
  not_merchant: "You have no merchant record yet.",
  cross_owner: "That merchant record is not yours.",
  suspended: "Your merchant record is suspended.",
  nervixpay_not_found: "No NervixPay account has that id.",
  nervixpay_in_use: "That NervixPay account is linked to another merchant.",
  invalid_nervixpay_id: "A NervixPay id is 1 to 64 letters, digits, _ or -.",
  invalid_origin: "Enter a public website starting with https://, such as https://example.com.",
  offer_not_eligible: "That listing cannot be the offer.",
  invalid_listing_id: "Choose one of your listings.",
  passport_changed: "The passport changed during the check. Run the check again.",
  unchanged_since_rejection: "Nothing changed since the rejection. Fix what the reason names, or check again tomorrow.",
  cap_reached: "Too many checks. Try again in a minute.",
  not_ready: "Only a ready passport can be decided.",
  review_stale: "This passport changed since you opened the queue. The queue was reloaded: review it again.",
  version_required: "Reload the queue and review the passport again.",
  invalid_reason: "Give a plain-text reason of up to 500 characters.",
  forbidden: "Admins only.",
  demo_disabled: "The Business Passport is not available on the public demo.",
  invalid_business_name: "A business name is 2 to 60 characters of plain text.",
  name_required: "Give the listing a name.",
  invalid_price: "Enter a price of zero or more.",
  unverified_merchant: "Your shop is already open: edit its listings in the house editor.",
  unknown_house: "Your catalogue is not linked to your merchant record. Contact support.",
});

/** B4: the words for a shop name locked by the passport approval (the server sends the same). */
export const nameLockedMessage = (name: string) =>
  `Your shop name is locked to your verified business name: ${name}. Contact support to change it.`;

/**
 * The lock message of a name_locked refusal: the server's own words, else rebuilt from its
 * lockedName; null for any other error.
 */
export function nameLockedText(error: unknown): string | null {
  const e = error as { code?: unknown; message?: unknown; lockedName?: unknown; details?: { lockedName?: unknown } } | null;
  if (e?.code !== "name_locked") return null;
  if (typeof e.message === "string" && e.message.startsWith("Your shop name is locked")) return e.message;
  const name = e.lockedName ?? e.details?.lockedName;
  return typeof name === "string" && name ? nameLockedMessage(name) : "Your shop name is locked to your verified business name. Contact support to change it.";
}

/** The server refused a decision because the passport changed after the admin looked: reload the queue. */
export const isStaleReview = (error: unknown) => codeOf(error) === "review_stale";

/** A user-facing explanation of a refused request. */
export function refusalMessage(error: unknown): string {
  const locked = nameLockedText(error);
  if (locked) return locked;
  const code = codeOf(error);
  if (code && REFUSALS[code]) return REFUSALS[code];
  return error instanceof Error ? error.message : "Something went wrong.";
}

export interface LoadErrorView {
  readonly message: string;
  /** Retrying can help (a network or server error), unlike a refusal that stays true. */
  readonly retry: boolean;
  /** Point the player to the membership panel. */
  readonly membership: boolean;
}

const NEEDS_MEMBERSHIP = Object.freeze(["not_merchant", "insufficient_level"]);

/** What the panel shows when the passport cannot load: a next step for a player who is no merchant yet. */
export function loadErrorView(error: unknown): LoadErrorView {
  const code = codeOf(error);
  if (code === "not_merchant") {
    return Object.freeze({ message: "Become a merchant member to start a passport. Your merchant record is made when you set up your house.", retry: false, membership: true });
  }
  if (code && NEEDS_MEMBERSHIP.includes(code)) return Object.freeze({ message: refusalMessage(error), retry: false, membership: true });
  return Object.freeze({ message: refusalMessage(error), retry: true, membership: false });
}

/** The admin's reject reason, checked before sending (the server checks it again). */
export function rejectReasonError(reason: string): string | null {
  const t = reason.trim();
  if (t === "") return "Give a reason for the merchant.";
  if (t.length > REASON_MAX) return `Keep the reason to ${REASON_MAX} characters.`;
  if (MARKUP.test(t)) return "Use plain text, without < or >.";
  return null;
}

/** The business name, checked before sending (the server trims, collapses spaces and checks again). */
export function businessNameError(name: string): string | null {
  const t = name.trim().replace(/\s+/g, " ");
  if (t.length < BUSINESS_NAME.min || t.length > BUSINESS_NAME.max) return REFUSALS.invalid_business_name;
  if (MARKUP.test(t)) return "Use plain text, without < or >.";
  return null;
}

export interface DraftListingFields {
  readonly name: string;
  readonly description: string;
  readonly price: string;
  readonly currency: string;
}

export interface DraftListingResult {
  readonly listing: { readonly name: string; readonly description: string; readonly priceMinor: number; readonly currency: string } | null;
  readonly error: string | null;
}

const draftError = (error: string): DraftListingResult => Object.freeze({ listing: null, error });

/**
 * B1: the "add a listing" form as a draft listing. The passport's offer needs a price above
 * zero and a description, so the form asks for both; the server checks the offer again.
 */
export function draftListing(fields: DraftListingFields): DraftListingResult {
  const name = fields.name.trim();
  const description = fields.description.trim();
  const price = fields.price.trim();
  const currency = fields.currency.trim().toUpperCase();
  if (!name || name.length > LISTING_NAME_MAX) return draftError(`Give the listing a name of up to ${LISTING_NAME_MAX} characters.`);
  if (!description || description.length > LISTING_DESCRIPTION_MAX) return draftError(`Describe the listing in up to ${LISTING_DESCRIPTION_MAX} characters.`);
  if (MARKUP.test(name) || MARKUP.test(description)) return draftError("Use plain text, without < or >.");
  if (!PRICE.test(price)) return draftError("Enter a price such as 24 or 24.50.");
  const priceMinor = Math.round(Number(price.replace(",", ".")) * CENTS);
  if (priceMinor <= 0) return draftError("Enter a price above zero: your first offer cannot be free.");
  if (!CURRENCY.test(currency)) return draftError("Use a three-letter currency such as EUR.");
  return Object.freeze({ listing: Object.freeze({ name, description, priceMinor, currency }), error: null });
}
