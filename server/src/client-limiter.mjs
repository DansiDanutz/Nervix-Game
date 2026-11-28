/**
 * Per-client request budgets and the client key they are counted under.
 *
 * The client key is the socket address. Only when the socket is loopback (the
 * local deploy proxy, scripts/deploy/serve.mjs) is the right-most
 * X-Forwarded-For entry used instead: that entry is written by the proxy hop
 * itself, while entries to its left are client-controlled. A remote client can
 * therefore never choose its own key by sending the header.
 */

import { isIP } from "node:net";
import { AccessError } from "./entitlement.mjs";
import { createTokenBucket } from "./presence-transport.mjs";

/** Bound on tracked keys; the table starts over when it fills. */
export const MAX_TRACKED_CLIENTS = 1000;

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** The address a request is counted under (see the module comment). */
export function clientAddress(req) {
  const socketAddress = req?.socket?.remoteAddress ?? "unknown";
  if (!LOOPBACK.has(socketAddress)) return socketAddress;
  const forwarded = String(req?.headers?.["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const hop = forwarded.at(-1);
  return hop && isIP(hop) ? hop : socketAddress;
}

/** Route-handler form: `params.req` is the incoming request. */
export const clientKey = (params) => clientAddress(params?.req);

/** (key) => void, throwing a 429 AccessError (cap_reached) once `key` has spent its token bucket. */
export function createClientLimiter(rate, now = Date.now, message = "too many requests, retry shortly") {
  let buckets = new Map();
  return (key) => {
    if (!buckets.has(key) && buckets.size >= MAX_TRACKED_CLIENTS) buckets = new Map();
    if (!buckets.has(key)) buckets.set(key, createTokenBucket(rate, now));
    if (!buckets.get(key).take()) throw new AccessError(message, "cap_reached");
  };
}
