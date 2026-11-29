/**
 * Business Passport (M14-lite, plan section 7A): the merchant's three parts
 * (a NervixPay account, a website proof, one real offer) and the admin queue.
 *
 * The open-source client is untrusted: it sends one part input (an account
 * id, an origin, a listing id) or an admin's reject reason, and nothing else.
 * Every verdict, status and decision is the server's. The parsers here reject
 * any shape they do not know (PassportShapeError) instead of repairing it, so
 * the panel never shows a status the server did not send.
 */
import type { Call } from "./http";

export const PASSPORT_STATUSES = ["incomplete", "ready", "approved", "rejected", "revoked"] as const;
export type PassportStatus = (typeof PASSPORT_STATUSES)[number];
export const PART_KINDS = ["nervixpay", "website", "offer"] as const;
export type PartKind = (typeof PART_KINDS)[number];
const WEBSITE_METHODS = ["dns_txt", "meta_tag"] as const;
export type WebsiteMethod = (typeof WEBSITE_METHODS)[number];
const CHECK_RESULTS = ["pass", "fail"] as const;
export const REVOKE_CAUSES = ["owner_edit", "check_failed", "offer_withdrawn", "suspension"] as const;
export type RevokeCause = (typeof REVOKE_CAUSES)[number];

export interface PassportParts {
  readonly nervixpay: boolean;
  readonly website: boolean;
  readonly offer: boolean;
}

export interface WebsiteInstructions {
  readonly dnsTxt: { readonly name: string; readonly value: string };
  readonly metaTag: string;
}

export interface Passport {
  readonly merchantId: string;
  readonly status: PassportStatus;
  readonly parts: PassportParts;
  readonly nervixpayMerchantId: string | null;
  readonly nervixpayCheckedAt: string | null;
  readonly websiteOrigin: string | null;
  readonly websiteMethod: WebsiteMethod | null;
  readonly websiteVerifiedAt: string | null;
  readonly offerListingId: string | null;
  readonly offerCheckedAt: string | null;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
  readonly rejectReason: string | null;
  /** Why a revoked passport was revoked (null for any other status). */
  readonly revokeCause: RevokeCause | null;
  readonly lastCheckedAt: string | null;
  /** Owner view only: the random per-passport token. Null in the admin view. */
  readonly websiteToken: string | null;
  readonly instructions: WebsiteInstructions | null;
}

export interface PassportCheck {
  readonly kind: PartKind;
  readonly result: "pass" | "fail";
  readonly detail: Readonly<Record<string, unknown>> | null;
  readonly at: string | null;
}

export interface PassportOffer {
  readonly id: string;
  readonly name: string;
  readonly priceMinor: number;
  readonly currency: string;
  /** The server's verdict (the offer POST checks it again). */
  readonly eligible: boolean;
  readonly reason: string | null;
}

export interface OwnerPassport {
  readonly merchantId: string;
  /** The business name the shop opens under (B4); null from an older server. Approval locks it. */
  readonly businessName: string | null;
  readonly passport: Passport;
  /** Newest first. */
  readonly checks: readonly PassportCheck[];
  readonly offers: readonly PassportOffer[];
}

/** The offer listing as the admin sees it, with the server's verdict now. */
export interface QueuedOffer {
  readonly id: string;
  readonly name: string;
  readonly priceMinor: number;
  readonly currency: string;
  readonly description: string | null;
  readonly eligible: boolean;
}

/** A queue row: the admin view, the version a decision sends back, and what the admin judges the business by. */
export interface QueuedPassport extends Passport {
  readonly version: string;
  readonly merchantName: string;
  /** Other passports naming the same NervixPay account (existence is proven, control is not). */
  readonly nervixpayClaims: number;
  /** Null when the listing is gone or not this merchant's. */
  readonly offer: QueuedOffer | null;
}

export interface AdminPassports {
  readonly status: PassportStatus;
  readonly passports: readonly QueuedPassport[];
}

/** The server sent a body this client does not understand. */
export class PassportShapeError extends Error {
  constructor(what: string) {
    super(`unexpected passport response: ${what}`);
    this.name = "PassportShapeError";
  }
}

type Rec = Record<string, unknown>;

function rec(value: unknown, what: string): Rec {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PassportShapeError(what);
  return value as Rec;
}

function list(value: unknown, what: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new PassportShapeError(what);
  return value;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0) throw new PassportShapeError(what);
  return value;
}

function optText(value: unknown, what: string): string | null {
  if (value === null || value === undefined) return null;
  return text(value, what);
}

function flag(value: unknown, what: string): boolean {
  if (typeof value !== "boolean") throw new PassportShapeError(what);
  return value;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (!allowed.includes(value as T)) throw new PassportShapeError(what);
  return value as T;
}

function optOneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T | null {
  return value === null || value === undefined ? null : oneOf(value, allowed, what);
}

function parseParts(value: unknown): PassportParts {
  const p = rec(value, "parts");
  return Object.freeze({ nervixpay: flag(p.nervixpay, "parts.nervixpay"), website: flag(p.website, "parts.website"), offer: flag(p.offer, "parts.offer") });
}

function parseInstructions(value: unknown): WebsiteInstructions | null {
  if (value === null || value === undefined) return null;
  const i = rec(value, "instructions");
  const dns = rec(i.dnsTxt, "instructions.dnsTxt");
  return Object.freeze({
    dnsTxt: Object.freeze({ name: text(dns.name, "instructions.dnsTxt.name"), value: text(dns.value, "instructions.dnsTxt.value") }),
    metaTag: text(i.metaTag, "instructions.metaTag"),
  });
}

/** Decision fields must match the status: a rejection always has its reason. */
function checkDecision(p: Passport): Passport {
  if (p.status === "rejected" && (!p.rejectReason || !p.decidedAt)) throw new PassportShapeError("rejected without a reason");
  if (p.status === "approved" && !p.decidedAt) throw new PassportShapeError("approved without a decision time");
  return p;
}

export function parsePassport(value: unknown): Passport {
  const p = rec(value, "passport");
  return checkDecision(Object.freeze({
    merchantId: text(p.merchantId, "merchantId"),
    status: oneOf(p.status, PASSPORT_STATUSES, "status"),
    parts: parseParts(p.parts),
    nervixpayMerchantId: optText(p.nervixpayMerchantId, "nervixpayMerchantId"),
    nervixpayCheckedAt: optText(p.nervixpayCheckedAt, "nervixpayCheckedAt"),
    websiteOrigin: optText(p.websiteOrigin, "websiteOrigin"),
    websiteMethod: optOneOf(p.websiteMethod, WEBSITE_METHODS, "websiteMethod"),
    websiteVerifiedAt: optText(p.websiteVerifiedAt, "websiteVerifiedAt"),
    offerListingId: optText(p.offerListingId, "offerListingId"),
    offerCheckedAt: optText(p.offerCheckedAt, "offerCheckedAt"),
    decidedBy: optText(p.decidedBy, "decidedBy"),
    decidedAt: optText(p.decidedAt, "decidedAt"),
    rejectReason: optText(p.rejectReason, "rejectReason"),
    revokeCause: optOneOf(p.revokeCause, REVOKE_CAUSES, "revokeCause"),
    lastCheckedAt: optText(p.lastCheckedAt, "lastCheckedAt"),
    websiteToken: optText(p.websiteToken, "websiteToken"),
    instructions: parseInstructions(p.instructions),
  }));
}

function parseCheck(value: unknown): PassportCheck {
  const c = rec(value, "check");
  const detail = c.detail === null || c.detail === undefined ? null : Object.freeze({ ...rec(c.detail, "check.detail") });
  return Object.freeze({
    kind: oneOf(c.kind, PART_KINDS, "check.kind"),
    result: oneOf(c.result, CHECK_RESULTS, "check.result"),
    detail,
    at: optText(c.at, "check.at"),
  });
}

function parseOffer(value: unknown): PassportOffer {
  const o = rec(value, "offer");
  if (!Number.isSafeInteger(o.priceMinor) || (o.priceMinor as number) < 0) throw new PassportShapeError("offer.priceMinor");
  return Object.freeze({
    id: text(o.id, "offer.id"),
    name: text(o.name, "offer.name"),
    priceMinor: o.priceMinor as number,
    currency: text(o.currency, "offer.currency"),
    eligible: flag(o.eligible, "offer.eligible"),
    reason: optText(o.reason, "offer.reason"),
  });
}

/** The owner's view (GET /me/passport and every owner write). */
export function parseOwnerPassport(body: unknown): OwnerPassport {
  const b = rec(body, "body");
  const merchantId = text(b.merchantId, "merchantId");
  const passport = parsePassport(b.passport);
  if (passport.merchantId !== merchantId) throw new PassportShapeError("passport of another merchant");
  return Object.freeze({
    merchantId,
    businessName: optText(b.businessName, "businessName"),
    passport,
    checks: Object.freeze(list(b.checks, "checks").map(parseCheck)),
    offers: Object.freeze(list(b.offers, "offers").map(parseOffer)),
  });
}

function count(value: unknown, what: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new PassportShapeError(what);
  return value as number;
}

function parseQueuedOffer(value: unknown): QueuedOffer | null {
  if (value === null) return null;
  const o = rec(value, "queue offer");
  return Object.freeze({
    id: text(o.id, "offer.id"), name: text(o.name, "offer.name"), priceMinor: count(o.priceMinor, "offer.priceMinor"),
    currency: text(o.currency, "offer.currency"), description: optText(o.description, "offer.description"), eligible: flag(o.eligible, "offer.eligible"),
  });
}

function parseQueued(value: unknown): QueuedPassport {
  const q = rec(value, "queued passport");
  return Object.freeze({
    ...parsePassport(q),
    version: text(q.version, "version"),
    merchantName: text(q.merchantName, "merchantName"),
    nervixpayClaims: count(q.nervixpayClaims, "nervixpayClaims"),
    offer: parseQueuedOffer(q.offer),
  });
}

/** GET /admin/passports. */
export function parseAdminPassports(body: unknown): AdminPassports {
  const b = rec(body, "body");
  return Object.freeze({
    status: oneOf(b.status, PASSPORT_STATUSES, "status"),
    passports: Object.freeze(list(b.passports, "passports").map(parseQueued)),
  });
}

/** POST /admin/passports/:id/approve|reject. */
export const parseDecision = (body: unknown): Passport => parsePassport(rec(body, "body").passport);

const merchantPath = (merchantId: string, part: string) => `/merchants/${encodeURIComponent(merchantId)}/passport/${part}`;
const adminPath = (merchantId: string, action: string) => `/admin/passports/${encodeURIComponent(merchantId)}/${action}`;

export const passportEndpoints = (call: Call) => ({
  /** The caller's own merchant and passport (404 not_merchant without a merchant record). */
  myPassport: async () => parseOwnerPassport(await call<unknown>("/me/passport")),
  /** B4: the business name the shop opens under; the server trims, checks and (once approved) locks it. */
  setBusinessName: async (merchantId: string, businessName: string) =>
    parseOwnerPassport(await call<unknown>(merchantPath(merchantId, "name"), { businessName })),
  /** The server looks the account up (demo adapter in local and test runs). */
  setNervixpay: async (merchantId: string, nervixpayMerchantId: string) =>
    parseOwnerPassport(await call<unknown>(merchantPath(merchantId, "nervixpay"), { nervixpayMerchantId })),
  /** Names the site; the server returns the random token and the proof instructions. */
  startWebsite: async (merchantId: string, origin: string) =>
    parseOwnerPassport(await call<unknown>(merchantPath(merchantId, "website"), { origin })),
  chooseOffer: async (merchantId: string, listingId: string) =>
    parseOwnerPassport(await call<unknown>(merchantPath(merchantId, "offer"), { listingId })),
  /** Runs all three checks on the server (rate limited per merchant). */
  checkPassport: async (merchantId: string) => parseOwnerPassport(await call<unknown>(merchantPath(merchantId, "check"), {})),
  adminQueue: async () => parseAdminPassports(await call<unknown>("/admin/passports?status=ready")),
  /** `version` is the queue row's: the server refuses the decision if the passport changed since. */
  approve: async (merchantId: string, version: string) => parseDecision(await call<unknown>(adminPath(merchantId, "approve"), { version })),
  reject: async (merchantId: string, reason: string, version: string) =>
    parseDecision(await call<unknown>(adminPath(merchantId, "reject"), { reason, version })),
});

export type PassportCalls = ReturnType<typeof passportEndpoints>;
