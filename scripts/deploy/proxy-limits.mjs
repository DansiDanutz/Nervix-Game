/**
 * What the demo proxy (serve.mjs) may hold open on the API at once (T30).
 *
 * The API caps its open connections in total and per socket address
 * (server/src/connection-cap.mjs), but behind this proxy every client reaches
 * it from loopback, which that per-address cap does not count. Here the
 * client is known: serve.mjs `forwardedFor` gives the address tailscaled's
 * Funnel hop wrote, the same address the API's rate limits are keyed on. So
 * the proxy keeps three counts and opens nothing on the API past any of them:
 *
 * - `perClient`: API requests and presence sockets one client address has in
 *   flight, together. A request with no address tailscaled wrote is counted
 *   under the loopback address: one shared budget, never an unlimited one.
 * - `apiRequests`: API requests in flight in all.
 * - `upgrades`: presence sockets open in all. A pool of their own, so slow
 *   requests cannot shut presence out.
 *
 * A place is a connection to the API, so it is held for as long as that
 * connection is in use and given back only when the upstream request or
 * socket has closed (serve.mjs), not when the client has its answer: the API
 * answers some requests before their body has arrived, and the upstream
 * connection is still open then.
 *
 * `apiRequests + upgrades` stays under the API's total
 * (NERVIX_API_MAX_CONNECTIONS, 1024) with room to spare, so the proxy cannot
 * fill the API by itself. These are constants, sized against the API's
 * defaults: lowering the API's total below their sum plus some headroom
 * gives that guarantee up.
 *
 * Not covered: a client with many addresses (an IPv6 prefix) is many clients
 * here and can fill a pool. Others then get 503 from the proxy until it
 * drains, but the API itself still has room, and each pool only blocks its
 * own kind.
 */

/** 32 per client: the demo's 8 presence sockets per address and a browser's six HTTP connections, four times over for a shared address. */
export const PROXY_LIMITS = Object.freeze({ perClient: 32, apiRequests: 256, upgrades: 512 });

const POOLS = Object.freeze(["apiRequests", "upgrades"]);
const REFUSED_CLIENT = Object.freeze({ ok: false, reason: "client" });
const REFUSED_BUSY = Object.freeze({ ok: false, reason: "busy" });

/**
 * The counts for one proxy. `take(pool, client)` answers `{ ok: true, release }`
 * and holds a place until `release()` (once; later calls do nothing), or
 * `{ ok: false, reason }` holding nothing: "client" when that client is at
 * its cap, "busy" when the pool is full.
 */
export function createProxyLimits(limits = PROXY_LIMITS) {
  const { perClient, ...totals } = { ...PROXY_LIMITS, ...limits };
  const inFlight = new Map(POOLS.map((pool) => [pool, 0]));
  const perClientOpen = new Map();

  const release = (pool, client) => {
    inFlight.set(pool, inFlight.get(pool) - 1);
    const left = perClientOpen.get(client) - 1;
    if (left > 0) perClientOpen.set(client, left);
    else perClientOpen.delete(client);
  };

  return Object.freeze({
    take(pool, client) {
      if (!inFlight.has(pool)) throw new Error(`unknown pool ${pool}`);
      const held = perClientOpen.get(client) ?? 0;
      if (held >= perClient) return REFUSED_CLIENT;
      if (inFlight.get(pool) >= totals[pool]) return REFUSED_BUSY;
      inFlight.set(pool, inFlight.get(pool) + 1);
      perClientOpen.set(client, held + 1);
      let released = false;
      return Object.freeze({
        ok: true,
        release() {
          if (released) return;
          released = true;
          release(pool, client);
        },
      });
    },
    inFlight: (pool) => inFlight.get(pool),
    /** The most `pool` may hold. */
    capacity: (pool) => totals[pool],
    /** Clients with something in flight now: nothing is kept for one that has none. */
    trackedClients: () => perClientOpen.size,
  });
}
