/**
 * Route policy for public demo mode. Applied by createRoutes when
 * ctx.publicDemo is set:
 *
 * - every route that creates, pays, fulfils or refunds an order or campaign
 *   (even the simulated demo adapter) answers 403 demo_disabled, so no payment
 *   can be started or marked paid from the internet;
 * - merchant-assistant messages are budgeted per client, since each one writes
 *   a conversation row.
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
]);

export const PUBLIC_DEMO_LIMITED = Object.freeze({
  "POST /agent/:propertyId/message": Object.freeze({ burst: 20, perSecond: 0.5 }),
  "POST /agent/:propertyId/speak": Object.freeze({ burst: 20, perSecond: 0.5 }),
});

const disabled = (key) => async () => {
  throw new AccessError(`${key} is disabled in the public demo`, "demo_disabled");
};

function limited(handler, rate, now) {
  const limit = createClientLimiter(rate, now, "too many assistant requests, retry shortly");
  return async (body, params) => {
    limit(clientKey(params));
    return handler(body, params);
  };
}

/** A new frozen route table with the public demo policy applied. Every listed key must exist. */
export function applyPublicDemoPolicy(routes, now = Date.now) {
  const out = { ...routes };
  for (const key of PUBLIC_DEMO_DISABLED) {
    if (!Object.hasOwn(out, key)) throw new Error(`public demo policy names unknown route ${key}`);
    out[key] = disabled(key);
  }
  for (const [key, rate] of Object.entries(PUBLIC_DEMO_LIMITED)) {
    if (!Object.hasOwn(out, key)) throw new Error(`public demo policy names unknown route ${key}`);
    out[key] = limited(out[key], rate, now);
  }
  return Object.freeze(out);
}
