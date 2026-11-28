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

/** The refusal for a write request, or null when it may proceed: { status, error, message }. */
export function writeRefusal(req, allowedOrigins) {
  if (!isWriteMethod(req.method)) return null;
  if (!isJsonContentType(req.headers["content-type"])) {
    return { status: 415, error: "unsupported_media_type", message: "writes must be sent as application/json" };
  }
  if (isCrossSiteCookieWrite(req, allowedOrigins)) {
    return { status: 403, error: "cross_origin", message: "cross-site writes are not allowed" };
  }
  return null;
}

const MISDIRECTED = 421;

/** The refusal for a request whose Host is not trusted, or null (also null when no list is set). */
export function hostRefusal(req, trustedHosts) {
  if (!trustedHosts) return null;
  if (trustedHosts.includes(hostnameOf(req.headers.host))) return null;
  return { status: MISDIRECTED, error: "untrusted_host", message: "this server does not answer for that Host" };
}
