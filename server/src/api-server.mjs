/**
 * The API's node:http server, with deadlines for receiving a request.
 *
 * Node's defaults give a client 60 s to send its headers and 300 s to send
 * the whole request, so a connection that sends a byte now and then is held
 * for minutes. No request to this API needs that: a body is at most 64 KiB
 * (MAX_BODY_BYTES in routes/http.mjs). These are the public demo proxy's own
 * values (scripts/deploy/serve.mjs), so the API is no softer when something
 * else, or nothing, is in front of it. They bound receiving the request only:
 * a slow handler and an upgraded presence socket are not affected.
 *
 * Node acts on a passed deadline at its next connection check, so the check
 * interval is part of the bound: with Node's 30 s the deadlines above would
 * be 45 s and 60 s in effect. With 5 s they are at most 20 s and 35 s.
 */

import http from "node:http";

export const HEADERS_TIMEOUT_MS = 15_000;
export const REQUEST_TIMEOUT_MS = 30_000;
export const CONNECTIONS_CHECK_INTERVAL_MS = 5_000;

/** A server (not listening) for `handler`; the options exist so tests can use deadlines of milliseconds. */
export function createApiServer(handler, options = {}) {
  const {
    headersTimeoutMs = HEADERS_TIMEOUT_MS,
    requestTimeoutMs = REQUEST_TIMEOUT_MS,
    connectionsCheckingInterval = CONNECTIONS_CHECK_INTERVAL_MS,
  } = options;
  return http.createServer({ headersTimeout: headersTimeoutMs, requestTimeout: requestTimeoutMs, connectionsCheckingInterval }, handler);
}
