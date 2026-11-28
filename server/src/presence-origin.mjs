/**
 * The Origin allow-list for presence upgrades (S4/C4), split out of
 * presence.mjs. Pure: reads only the request headers it is given.
 */

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const LOOPBACK_SOCKETS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const HTTPS = "https";

export const parseOrigins = (value) => (value ?? "").split(",").map((o) => o.trim()).filter(Boolean);
/** The lower-cased hostname of a Host header value, port removed ("[::1]:80" -> "[::1]"). */
export const hostnameOf = (host) => (host ?? "").replace(/:\d+$/, "").toLowerCase();

/**
 * The scheme the client used: the proxy's X-Forwarded-Proto, trusted only from
 * a loopback socket (scripts/deploy/serve.mjs sets it), else plain http (this
 * server speaks only http).
 */
function requestScheme(req) {
  const fromProxy = LOOPBACK_SOCKETS.has(req.socket?.remoteAddress) && String(req.headers["x-forwarded-proto"] ?? "").toLowerCase() === HTTPS;
  return fromProxy ? HTTPS : "http";
}

/** The request's own origin (scheme, Host and port, default ports normalized), or null when the Host is unusable. */
function requestOrigin(req) {
  const host = String(req.headers.host ?? "").trim();
  if (!host || /[/?#@\\]/.test(host)) return null;
  try {
    return new URL(`${requestScheme(req)}://${host}`).origin;
  } catch {
    return null;
  }
}

/**
 * May a page at `req.headers.origin` open a presence socket (or send a cookie
 * write)? No Origin means a non-browser client, which carries no ambient
 * cookie. Otherwise the origin must be allowlisted, exactly the request's own
 * origin (scheme, host and port: M4), or loopback talking to a loopback host
 * on any port (the Vite dev proxy, which rewrites Host but not Origin).
 */
export function originAllowed(req, allowedOrigins) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const originHost = parsed.hostname.toLowerCase();
  const requestHost = hostnameOf(req.headers.host);
  if (LOOPBACK.has(originHost) && LOOPBACK.has(requestHost)) return true;
  return parsed.origin === requestOrigin(req);
}
