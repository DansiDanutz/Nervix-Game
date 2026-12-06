/**
 * Route policy for public demo mode. Applied by createRoutes when
 * ctx.publicDemo is set:
 *
 * - every route that creates, pays, fulfils or refunds an order, campaign or
 *   membership (even the simulated demo adapter) answers 403 demo_disabled, so
 *   no payment can be started or marked paid from the internet;
 * - every Business Passport route (M14-lite), reads included, answers 403
 *   demo_disabled: no merchant can be verified and no outbound website check
 *   can be triggered from the internet;
 * - every Deed flow write (M4: plot hold and release, the wizard's draft,
 *   publish and unpublish) answers 403 demo_disabled;
 * - merchant-assistant messages are budgeted per client, since each one writes
 *   a conversation row;
 * - the public demo membership (POST /memberships/demo) is budgeted per client.
 *   Review (M3): it moves no money and is off unless
 *   NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1; the safety argument is on
 *   publicDemoGrant in routes/memberships.mjs and in the plan's threat table (T24);
 * - the traveller's journal (POST /me/journal, W4) is served unchanged. Review:
 *   it writes only the session user's own rows, at most one per landmark of a
 *   closed contract list (seven), stores no text a visitor chose, moves no
 *   money and grants nothing, and carries its own per-client budget in every
 *   mode (routes/journal.mjs; the plan's threat table, T29);
 * - casino seat holds and the table-app return point (POST /casino/seats/claim,
 *   POST /casino/seats/release, PUT /me/return) are served unchanged. Review:
 *   they write only the session user's own seat (one hold, coordinates taken
 *   from the seat contract, a body userId ignored), move no money and grant
 *   nothing. Slots in the salon are decorative. Holds are in-process and the
 *   return row is one per user (routes/casino.mjs; threat table, T32);
 * - every other write route is listed in PUBLIC_DEMO_ALLOWED. A write route in
 *   none of the three lists makes applyPublicDemoPolicy throw, so a new route
 *   is never exposed to the internet by default (T9).
 */

import { AccessError } from "../entitlement.mjs";
import { clientKey, createClientLimiter } from "../client-limiter.mjs";

export const PUBLIC_DEMO_DISABLED = Object.freeze([
  "POST /orders",
  "POST /orders/:id/events",
  "POST /orders/:id/fulfil",
  "POST /orders/:id/refund",
  "POST /webhooks/nervixpay",
  "POST /agent/:propertyId/confirm",
  "POST /campaigns",
  "POST /campaigns/:id/request-payment",
  "POST /campaigns/:id/pay",
  "POST /campaigns/:id/tick",
  "POST /campaigns/:id/pause",
  "POST /campaigns/:id/resume",
  "POST /campaigns/:id/cancel",
  // M3 memberships: money, or a free entitlement that stands in for money.
  "POST /memberships/checkout",
  "POST /memberships/trial",
  "POST /memberships/cancel",
  "POST /memberships/demo/pay",
  // M14-lite Business Passport: merchant verification, admin decisions and
  // outbound website checks (SSRF surface). Its reads are in PUBLIC_DEMO_DISABLED_READS.
  "POST /merchants/:merchantId/passport/name",
  "POST /merchants/:merchantId/passport/nervixpay",
  "POST /merchants/:merchantId/passport/website",
  "POST /merchants/:merchantId/passport/offer",
  "POST /merchants/:merchantId/passport/check",
  "POST /admin/passports/:merchantId/approve",
  "POST /admin/passports/:merchantId/reject",
  // M4 Deed flow: holding a plot, writing the draft and opening a shop need a
  // real merchant membership and passport, which the public demo never grants.
  "POST /plots/:plotId/hold",
  "DELETE /plots/:plotId/hold",
  "PATCH /houses/:propertyId/draft",
  "POST /houses/:propertyId/publish",
  "POST /houses/:propertyId/unpublish",
]);

/**
 * Read routes the public demo also refuses. Reads are not classified by
 * default; these are listed because the whole Business Passport is off there
 * (a passport carries the merchant's website token; the admin queue is admin).
 */
export const PUBLIC_DEMO_DISABLED_READS = Object.freeze([
  "GET /me/passport",
  "GET /merchants/:merchantId/passport",
  "GET /admin/passports",
]);

export const PUBLIC_DEMO_LIMITED = Object.freeze({
  "POST /agent/:propertyId/message": Object.freeze({ burst: 20, perSecond: 0.5 }),
  "POST /agent/:propertyId/speak": Object.freeze({ burst: 20, perSecond: 0.5 }),
  // Reviewed in M3 (see the module comment): at most 3 tries per client, then one per 10 minutes.
  "POST /memberships/demo": Object.freeze({ burst: 3, perSecond: 1 / 600 }),
});

/** Write routes the public demo serves unchanged; each enforces its own session authority. */
export const PUBLIC_DEMO_ALLOWED = Object.freeze([
  "POST /session",
  "POST /auth/signup",
  "POST /auth/login",
  "POST /auth/verify",
  "POST /auth/logout",
  "POST /me/profile",
  "PUT /me/avatar",
  "PUT /me/privacy",
  "POST /progress",
  "POST /me/journal",
  "POST /casino/seats/claim",
  "POST /casino/seats/release",
  "PUT /me/return",
  "POST /merchants/provision",
  "POST /merchants/:merchantId/products",
  "PATCH /merchants/:merchantId/agent",
  "PATCH /merchants/:merchantId/appearance",
  "POST /merchants/:merchantId/knowledge",
  "POST /merchants/:merchantId/knowledge/:id/approve",
  "POST /merchants/:merchantId/apps/:appId/connect",
  "DELETE /merchants/:merchantId/apps/:appId/connect",
  "POST /admin/merchants/:merchantId/verify",
  "POST /admin/merchants/:merchantId/suspend",
  "POST /admin/merchants/:merchantId/reinstate",
  "POST /businesses",
  "POST /businesses/:id/products",
  "POST /builders",
  "POST /builders/:id/offerings",
  "PATCH /builders/:id/offerings/:offeringId",
  "PATCH /houses/:propertyId/profile",
  "POST /houses/:propertyId/listings",
  "PATCH /houses/:propertyId/listings/:listingId",
]);

const WRITE_METHODS = Object.freeze(["POST", "PATCH", "PUT", "DELETE"]);

/** True for a "METHOD /path" key whose method writes. */
export const isWriteRoute = (key) => WRITE_METHODS.includes(key.split(" ")[0]);

const CLASSIFIED = new Set([...PUBLIC_DEMO_DISABLED, ...Object.keys(PUBLIC_DEMO_LIMITED), ...PUBLIC_DEMO_ALLOWED]);

/** Write routes in `routes` that the policy does not classify (empty when every write is classified). */
export function unclassifiedWriteRoutes(routes) {
  return Object.keys(routes).filter((key) => isWriteRoute(key) && !CLASSIFIED.has(key));
}

/**
 * A wrapper keeps the wrapped handler's raw-body marker (M5, R5): dispatch reads
 * it off the handler, so a dropped marker would send a raw-body route through
 * the JSON rule (415) instead of its own response.
 */
const keepRawBody = (handler, wrapped) => (handler?.rawBody ? Object.freeze(Object.assign(wrapped, { rawBody: handler.rawBody })) : wrapped);

const disabled = (key, handler) => keepRawBody(handler, async () => {
  throw new AccessError(`${key} is disabled in the public demo`, "demo_disabled");
});

function limited(handler, rate, now) {
  const limit = createClientLimiter(rate, now, "too many assistant requests, retry shortly");
  return keepRawBody(handler, async (body, params) => {
    limit(clientKey(params));
    return handler(body, params);
  });
}

/** A new frozen route table with the public demo policy applied. Every listed key must exist and every write route be classified. */
export function applyPublicDemoPolicy(routes, now = Date.now) {
  const unclassified = unclassifiedWriteRoutes(routes);
  if (unclassified.length > 0) throw new Error(`public demo policy has no rule for unclassified write route ${unclassified.join(", ")}`);
  for (const key of PUBLIC_DEMO_ALLOWED) {
    if (!Object.hasOwn(routes, key)) throw new Error(`public demo policy names unknown route ${key}`);
  }
  const out = { ...routes };
  for (const key of [...PUBLIC_DEMO_DISABLED, ...PUBLIC_DEMO_DISABLED_READS]) {
    if (!Object.hasOwn(out, key)) throw new Error(`public demo policy names unknown route ${key}`);
    out[key] = disabled(key, out[key]);
  }
  for (const [key, rate] of Object.entries(PUBLIC_DEMO_LIMITED)) {
    if (!Object.hasOwn(out, key)) throw new Error(`public demo policy names unknown route ${key}`);
    out[key] = limited(out[key], rate, now);
  }
  return Object.freeze(out);
}
