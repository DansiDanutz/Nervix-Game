/**
 * Does a merchant's site let other pages show it? The answer is the site's own
 * response headers, read through the SSRF guard of passport-fetch.mjs. The
 * client compares them with its own origin before it opens the site inside a
 * house, so a site that refuses is offered in a new tab, not as a dead frame.
 *
 * Results are cached per URL; concurrent visitors share one request.
 */
import { fetchPageHeaders } from "./passport-fetch.mjs";

export const FRAMING_CACHE_MS = 10 * 60 * 1000;
export const MAX_CACHED_SITES = 500;
const MAX_POLICIES = 8;
const MAX_SOURCES = 32;

const UNKNOWN = Object.freeze({ known: false, frameAncestors: Object.freeze([]), sameOriginOnly: false });

/** The source list of each policy's first frame-ancestors directive; a page must satisfy all of them. */
function frameAncestors(header) {
  return String(header ?? "").split(",").flatMap((policy) => {
    const directive = policy.split(";").map((d) => d.trim().split(/\s+/)).find(([name]) => name.toLowerCase() === "frame-ancestors");
    return directive ? [directive.slice(1)] : [];
  });
}

/** Headers -> { known, frameAncestors, sameOriginOnly }. frame-ancestors replaces X-Frame-Options, as in browsers. */
export function framingOf(headers) {
  if (!headers) return UNKNOWN;
  const lists = frameAncestors(headers["content-security-policy"]);
  // A policy too long to repeat in full is reported as unknown, never shortened to a laxer one.
  if (lists.length > MAX_POLICIES || lists.some((l) => l.length > MAX_SOURCES)) return UNKNOWN;
  const legacy = String(headers["x-frame-options"] ?? "").toLowerCase();
  return Object.freeze({ known: true, frameAncestors: lists, sameOriginOnly: lists.length === 0 && /\b(deny|sameorigin)\b/.test(legacy) });
}

/** (url) => Promise<framing>, cached. `deps` null means no network (test runs): always unknown. */
export function createSiteFraming({ deps, now = Date.now }) {
  const cache = new Map(); // insertion order = age
  return (url) => {
    if (!deps) return Promise.resolve(UNKNOWN);
    const hit = cache.get(url);
    if (hit && now() - hit.at < FRAMING_CACHE_MS) return hit.result;
    cache.delete(url);
    if (cache.size >= MAX_CACHED_SITES) cache.delete(cache.keys().next().value);
    const result = fetchPageHeaders(url, deps).then(framingOf);
    cache.set(url, { at: now(), result });
    return result;
  };
}
