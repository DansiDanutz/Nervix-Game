/**
 * How many connections the API server holds open at once (T30).
 *
 * The request deadlines (api-server.mjs) bound how long one connection may
 * take to send a request, and the body cap how much it may send. Neither
 * bounds how many connections do so at the same time: each may hold up to
 * 64 KiB for up to 35 s. Two caps close that:
 *
 * - In total, `server.maxConnections`: Node closes a connection past it
 *   before reading anything. Presence sockets are upgraded on this same
 *   server and stay its connections for as long as they are open, so they
 *   are counted in the total. The total must therefore leave room for every
 *   presence socket (PRESENCE_MAX_CONNECTIONS) plus MIN_HTTP_HEADROOM, or
 *   the server refuses to start: a full square must not shut out HTTP.
 * - Per remote address (createConnectionGate), so one address cannot take
 *   the whole total. Presence sockets count here too.
 *
 * Loopback is not counted per address. That is the trust model the rate
 * limits already use (client-limiter.mjs): a loopback socket is the local
 * deploy proxy (scripts/deploy/serve.mjs) or this machine, and the client
 * behind it is known only from the X-Forwarded-For hop the proxy writes,
 * which does not exist yet when a connection is accepted. Counting loopback
 * would put every client of the public demo under one address. Behind the
 * proxy the total is therefore the only cap here, and the per-client cap is
 * the proxy's, which does know the client (scripts/deploy/proxy-limits.mjs):
 * it opens at most 32 requests and presence sockets per client address and
 * 768 in all, under this total.
 *
 * The per-address key is the whole address, so where the API is reached
 * directly a client that owns an IPv6 prefix (a /64) can use a new address
 * for each connection and is bounded by the total alone.
 *
 * A connection past either cap is closed with nothing written: nothing has
 * been read from it, and an answer would cost a write for each connection of
 * a flood. Refusals are counted and logged as counts only (no address), at
 * most one line a minute (createRefusalLog).
 *
 * Both caps are configuration, validated once at startup (index.mjs) so an
 * invalid value stops the server. Error messages name the variable, never
 * its value.
 */

import { isLoopbackAddress } from "./client-limiter.mjs";
import { createAddressCounter } from "./presence-admission.mjs";
import { DEFAULT_MAX_CONNECTIONS as PRESENCE_DEFAULT_MAX_CONNECTIONS } from "./presence-config.mjs";
import { presenceSettingsFromEnv } from "./presence-transport.mjs";

export class ConnectionConfigError extends Error {
  constructor(problems) {
    super(`invalid connection config: ${problems.join("; ")}`);
    this.name = "ConnectionConfigError";
  }
}

/**
 * 1024 in all: the 400 presence sockets of a full default server and 624 for
 * HTTP. 64 per address: a browser opens at most six HTTP connections and one
 * presence socket, so about nine players behind one shared address, while 16
 * addresses are needed to fill the total.
 */
export const CONNECTION_DEFAULTS = Object.freeze({ maxConnections: 1024, maxPerAddress: 64 });

/** The least the total must leave for HTTP beside every presence socket. */
export const MIN_HTTP_HEADROOM = 64;

const TOTAL_ENV = "NERVIX_API_MAX_CONNECTIONS";
const PRESENCE_ENV = "PRESENCE_MAX_CONNECTIONS";
const SPEC = Object.freeze({
  maxConnections: Object.freeze({ env: TOTAL_ENV, min: 1, max: 65_536 }),
  maxPerAddress: Object.freeze({ env: "NERVIX_API_MAX_CONNECTIONS_PER_ADDRESS", min: 1, max: 65_536 }),
});
const INTEGER = /^\d+$/;

function readInteger(env, key, problems) {
  const { env: name, min, max } = SPEC[key];
  const raw = String(env[name] ?? "").trim();
  if (raw === "") return CONNECTION_DEFAULTS[key];
  const value = INTEGER.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    problems.push(`${name} must be an integer from ${min} to ${max}`);
    return CONNECTION_DEFAULTS[key];
  }
  return value;
}

/** The validated, frozen caps for `env`; throws ConnectionConfigError listing every problem. */
export function loadConnectionConfig(env = process.env) {
  const source = env ?? {};
  const problems = [];
  const values = Object.fromEntries(Object.keys(SPEC).map((key) => [key, readInteger(source, key, problems)]));
  // The presence cap in effect: presence.mjs reads it the same way (an invalid value keeps its default).
  const presenceMax = presenceSettingsFromEnv(source).maxConnections ?? PRESENCE_DEFAULT_MAX_CONNECTIONS;
  if (problems.length === 0 && values.maxConnections < presenceMax + MIN_HTTP_HEADROOM) {
    problems.push(`${TOTAL_ENV} must be at least ${PRESENCE_ENV} plus ${MIN_HTTP_HEADROOM}: presence sockets are counted in it`);
  }
  if (problems.length > 0) throw new ConnectionConfigError(problems);
  return Object.freeze(values);
}

const UNKNOWN_ADDRESS = "unknown";

/**
 * The per-address cap as a `connection` listener. A socket past its
 * address's cap is destroyed; an admitted one frees its place when it
 * closes, upgraded or not. `exemptAddress(address)` names the addresses that
 * are not counted (loopback, see the module comment); `onRefused("address")`
 * is told of each refusal.
 */
export function createConnectionGate({ maxPerAddress = CONNECTION_DEFAULTS.maxPerAddress, exemptAddress = isLoopbackAddress, onRefused = () => {} } = {}) {
  const open = createAddressCounter(maxPerAddress);
  return Object.freeze({
    onConnection(socket) {
      const address = socket.remoteAddress ?? UNKNOWN_ADDRESS;
      if (exemptAddress(address)) return;
      if (!open.admit(address)) {
        socket.destroy();
        return void onRefused("address");
      }
      socket.once("close", () => open.release(address));
    },
    /** Addresses with a connection open now: nothing is kept for one that has none. */
    trackedAddresses: () => open.size(),
  });
}

export const REFUSAL_LOG_INTERVAL_MS = 60_000;
const REFUSAL_KINDS = Object.freeze(["total", "address"]);

/**
 * Counts refused connections by cap ("total", "address") and writes them as
 * one line, at once for the first and then at most every `intervalMs`, on
 * the next refusal: a flood cannot fill the log, and a quiet server writes
 * nothing. The line carries counts only.
 */
export function createRefusalLog({ now = Date.now, log = (line) => console.warn(line), intervalMs = REFUSAL_LOG_INTERVAL_MS } = {}) {
  const zero = () => Object.fromEntries(REFUSAL_KINDS.map((kind) => [kind, 0]));
  let sinceStart = zero();
  let sinceReport = zero();
  let reportedAt = -Infinity;
  return Object.freeze({
    note(kind) {
      if (!REFUSAL_KINDS.includes(kind)) throw new Error(`unknown refusal ${kind}`);
      sinceStart = { ...sinceStart, [kind]: sinceStart[kind] + 1 };
      sinceReport = { ...sinceReport, [kind]: sinceReport[kind] + 1 };
      if (now() - reportedAt < intervalMs) return;
      log(`connections refused since the last report: ${sinceReport.total} past the total cap, ${sinceReport.address} past the per-address cap`);
      sinceReport = zero();
      reportedAt = now();
    },
    counts: () => Object.freeze({ ...sinceStart }),
  });
}
