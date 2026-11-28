/**
 * H2/C1: is a request from this machine's own client? A devCode run (no email
 * provider) hands sign-in codes to the caller and settles demo payments, so it
 * may answer only this machine.
 *
 * Header presence alone is not enough: the Vite dev proxy (changeOrigin, xfwd)
 * rewrites Host to 127.0.0.1 and appends the address it saw, so a Vite server
 * reachable from the LAN or through Funnel would otherwise turn any remote
 * client (curl sends no Origin) into a loopback one. A request is local only
 * when the trusted client address (clientAddress: the right-most
 * X-Forwarded-For hop from a loopback socket) is loopback, every forwarded hop
 * is loopback (a Funnel in front of Vite leaves the remote hop to its left),
 * any X-Forwarded-Host names this machine, there is no RFC 7239 Forwarded
 * header (its hops are not parsed), and any Origin is a loopback page.
 */

import { clientAddress, isLoopbackAddress } from "./client-limiter.mjs";
import { isLoopbackHost } from "./startup-guard.mjs";

const forwardedHops = (headers) =>
  String(headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** Hostname of an http origin or a Host-style "name:port" value; null when malformed. */
function hostnameOf(value) {
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

const isLoopbackOrigin = (origin) => {
  const host = hostnameOf(origin);
  return host !== null && isLoopbackHost(host);
};

/** True when a request may have come from another machine: refuse devCode sign-in and demo payments. */
export function notFromThisMachine(req) {
  const headers = req?.headers ?? {};
  if (headers.forwarded !== undefined) return true;
  if (!isLoopbackAddress(clientAddress(req))) return true;
  if (!forwardedHops(headers).every(isLoopbackAddress)) return true;
  const forwardedHost = headers["x-forwarded-host"];
  if (forwardedHost !== undefined && !isLoopbackOrigin(`http://${forwardedHost}`)) return true;
  // "null" (sandboxed frames) and malformed origins are not this machine.
  return headers.origin !== undefined && !isLoopbackOrigin(headers.origin);
}
