/**
 * House slugs for /h/:slug deep links (M4). The same rule as migration 025's
 * backfill and its CHECK: 3-48 characters of a-z, 0-9 and inner hyphens.
 * Pure; the store makes a slug unique by trying slugCandidates in order.
 */

export const SLUG = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/;
const BASE_MAX = 40;
const MIN = 3;
const CANDIDATES = 50;

export class SlugError extends Error {
  constructor(code, message) {
    super(message);
    this.name = code;
    this.code = code;
  }
}

const trimHyphens = (text) => text.replace(/^-+|-+$/g, "");

/** The slug a name suggests (what the migration backfill computes). Never throws. */
export function slugBase(name) {
  const folded = String(name ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const base = trimHyphens(trimHyphens(folded.replace(/[^a-z0-9]+/g, "-")).slice(0, BASE_MAX));
  return base.length >= MIN ? base : `shop-${base || "x"}`;
}

/** `base`, then base-2, base-3, ... (bounded), each a valid slug. */
export function slugCandidates(base) {
  const root = slugBase(base);
  return Object.freeze(Array.from({ length: CANDIDATES }, (_, i) => (i === 0 ? root : `${root}-${i + 1}`)));
}

/** A slug the owner typed: validated as given (lower-cased), never repaired. Throws SlugError. */
export function cleanSlug(raw) {
  if (typeof raw !== "string") throw new SlugError("invalid_slug", "slug must be text");
  const slug = raw.trim().toLowerCase();
  if (!SLUG.test(slug) || slug.includes("--")) throw new SlugError("invalid_slug", "use 3-48 letters, digits and single hyphens");
  return slug;
}
