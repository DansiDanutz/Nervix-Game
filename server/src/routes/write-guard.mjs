/**
 * Write-request guards for the dispatcher (M1, T5: CSRF).
 *
 * - Every write (POST, PATCH, PUT, DELETE) must be sent as JSON. HTML forms
 *   and beacons can only send form, multipart or text bodies, so they never
 *   reach a handler (415).
 * - A write that carries the session cookie must come from this site: a
 *   foreign Origin or `Sec-Fetch-Site: cross-site` is refused (403). The
 *   allow-list and same-host rule are the presence socket's (presence-origin.mjs).
 *   Bearer-token and cookieless writes carry no ambient credential.
 * - A raw-body route (marked with rawBodyRoute, never matched by path) reads
 *   bytes, so it skips the JSON rule but keeps the cookie Origin check (M5).
 *   Only an HMAC-verified provider webhook (`hmacVerified: true`) skips that
 *   check too: it carries no cookie, and its signature, verified by the
 *   handler before anything is read, is its only authority. A raw upload from
 *   a browser (for example listing photos) must never be marked hmacVerified.
 * - When the server has a trusted-host list (runs that hand out devCode), a
 *   request for any other Host is refused (421): a DNS-rebinding page is
 *   same-origin with itself, so only the Host header tells it apart.
 */

import { hostnameOf, originAllowed } from "../presence-origin.mjs";
import { cookie } from "./http.mjs";

export const WRITE_METHODS = Object.freeze(["POST", "PATCH", "PUT", "DELETE"]);
const SESSION_COOKIE = "nervix_session";
const JSON_MEDIA_TYPE = "application/json";

export const isWriteMethod = (method) => WRITE_METHODS.includes(method);

/** True when the Content-Type's media type is exactly application/json (any parameters). */
export function isJsonContentType(value) {
  const mediaType = String(value ?? "").split(";")[0].trim().toLowerCase();
  return mediaType === JSON_MEDIA_TYPE;
}

/** True when a cookie-authenticated request comes from another site. */
export function isCrossSiteCookieWrite(req, allowedOrigins) {
  if (!cookie(req, SESSION_COOKIE)) return false;
  if (String(req.headers["sec-fetch-site"] ?? "").toLowerCase() === "cross-site") return true;
  return !originAllowed(req, allowedOrigins);
}

/**
 * Marks `handler` as a raw-body route: the dispatcher hands it
 * `{ raw, headers }` instead of parsed JSON. `hmacVerified: true` is only for
 * provider webhooks whose handler verifies an HMAC signature over the raw
 * bytes; it is the only way to skip the cookie Origin check (see above).
 */
export function rawBodyRoute(handler, { hmacVerified = false } = {}) {
  const route = (body, params) => handler(body, params);
  route.rawBody = Object.freeze({ hmacVerified: hmacVerified === true });
  return Object.freeze(route);
}

const CROSS_ORIGIN = Object.freeze({ status: 403, error: "cross_origin", message: "cross-site writes are not allowed" });

/** The cross-site cookie-write refusal for a write request, or null. */
export function crossSiteRefusal(req, allowedOrigins) {
  if (!isWriteMethod(req.method)) return null;
  return isCrossSiteCookieWrite(req, allowedOrigins) ? CROSS_ORIGIN : null;
}

/** The refusal for a JSON write request, or null when it may proceed: { status, error, message }. */
export function writeRefusal(req, allowedOrigins) {
  if (!isWriteMethod(req.method)) return null;
  if (!isJsonContentType(req.headers["content-type"])) {
    return { status: 415, error: "unsupported_media_type", message: "writes must be sent as application/json" };
  }
  return crossSiteRefusal(req, allowedOrigins);
}

/** The refusal for a raw-body route: the Origin check, skipped only for an HMAC-verified webhook. */
export function rawBodyRefusal(req, allowedOrigins, rawBody) {
  return rawBody.hmacVerified ? null : crossSiteRefusal(req, allowedOrigins);
}

/**
 * Every JSON write hands its handler a plain object or is refused by the
 * dispatcher (400 invalid_json): handlers read fields off their body, and
 * `null`, which is valid JSON, made the unguarded ones throw (a 500 and a
 * logged stack per request). The routes listed here judge the shape of their
 * own body and answer with their own code, so they are handed whatever
 * parsed: POST /me/journal answers `invalid_journal` for a list, a string or
 * null. Add a route only with a test that it refuses each shape itself. A
 * route's own marker (like rawBodyRoute) would be the better home; this is a
 * list because the journal's files were not this change's to edit.
 */
export const OWN_BODY_SHAPE_ROUTES = Object.freeze(["POST /me/journal"]);

const MISDIRECTED = 421;

/** The refusal for a request whose Host is not trusted, or null (also null when no list is set). */
export function hostRefusal(req, trustedHosts) {
  if (!trustedHosts) return null;
  if (trustedHosts.includes(hostnameOf(req.headers.host))) return null;
  return { status: MISDIRECTED, error: "untrusted_host", message: "this server does not answer for that Host" };
}
