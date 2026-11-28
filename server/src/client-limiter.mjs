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

/** Bound on tracked keys; a full table evicts its least recently used key. */
export const MAX_TRACKED_CLIENTS = 1000;

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/** Is this a loopback address (a request the proxy could not attribute to a client)? */
export const isLoopbackAddress = (address) => LOOPBACK.has(address);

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
  const buckets = new Map(); // insertion order = recency: a used key is moved to the end
  return (key) => {
    const bucket = buckets.get(key) ?? createTokenBucket(rate, now);
    buckets.delete(key);
    if (buckets.size >= MAX_TRACKED_CLIENTS) buckets.delete(buckets.keys().next().value);
    buckets.set(key, bucket);
    if (!bucket.take()) throw new AccessError(message, "cap_reached");
  };
}
