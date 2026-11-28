/**
 * Boot guards against devCode account takeover (M1, T4) and self-settled
 * orders (C1).
 *
 * Without an email provider the sign-in routes return the code to the caller
 * (`devCode`), which is only safe when nobody but this machine can reach the
 * API. Without live NervixPay the order routes settle payments from a
 * participant's request (demo payments), which is only safe on such a server
 * too. So outside the public demo (own guard, loopback behind a proxy), a
 * server that listens beyond loopback needs both an email provider and live
 * payments. Test runs are not exempt: NODE_ENV=test never has live payments,
 * so a test run must listen on loopback.
 */

import { publicDemoEnabled } from "./public-demo.mjs";
import { livePaymentsAllowed } from "./payments-config.mjs";

export const DEFAULT_LISTEN_HOST = "127.0.0.1";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const isSet = (value) => String(value ?? "").trim() !== "";

/** The interface to listen on: HOST when set, else loopback. */
export const listenHost = (env = process.env) => (isSet(env.HOST) ? String(env.HOST).trim() : DEFAULT_LISTEN_HOST);

export const isLoopbackHost = (host) => LOOPBACK_HOSTS.has(String(host).toLowerCase());

/** Why this environment may not start (null when it may). Never includes secret values. */
export function startupRefusal(env = process.env) {
  if (publicDemoEnabled(env)) return null;
  const host = listenHost(env);
  if (isLoopbackHost(host)) return null;
  if (!isSet(env.RESEND_API_KEY)) {
    return `HOST=${host} is reachable from other machines but no email provider is configured (RESEND_API_KEY), so sign-in would hand out devCode; listen on loopback or configure email`;
  }
  if (!livePaymentsAllowed(env)) {
    return `HOST=${host} is reachable from other machines but live payments are off (NervixPay not configured), so buyers could settle their own orders; listen on loopback or configure live payments`;
  }
  return null;
}

/**
 * May this server settle orders from a participant's request (the demo
 * /orders/:id/events, /fulfil and /refund routes)? Only a test run or a
 * devCode run (no email provider) on loopback, or the public demo, whose route
 * policy disables those routes anyway. Never with live payments.
 */
export function demoPaymentsAllowed(env = process.env) {
  if (livePaymentsAllowed(env)) return false;
  if (publicDemoEnabled(env)) return true;
  if (!isLoopbackHost(listenHost(env))) return false;
  return env.NODE_ENV === "test" || !isSet(env.RESEND_API_KEY);
}

/** Throws when the server must not start on this environment. */
export function assertSafeStartup(env = process.env) {
  const reason = startupRefusal(env);
  if (reason) throw new Error(`server refused to start: ${reason}`);
}

/** The hostname of each parseable origin, lower-cased; unparseable entries are skipped. */
function originHostnames(origins) {
  return origins.flatMap((origin) => {
    try {
      return [new URL(origin).hostname.toLowerCase()];
    } catch {
      return [];
    }
  });
}

/**
 * The Host names the API answers for, or null for any. A run that hands out
 * devCode (no email provider, not the public demo) trusts only loopback names
 * and the allow-listed page origins, so a DNS-rebinding page, which is
 * same-origin with itself, cannot sign in as anyone through the browser.
 */
export function trustedHosts(env = process.env, allowedOrigins = []) {
  if (publicDemoEnabled(env) || isSet(env.RESEND_API_KEY)) return null;
  return Object.freeze([...new Set([...LOOPBACK_HOSTS, ...originHostnames(allowedOrigins)])]);
}
