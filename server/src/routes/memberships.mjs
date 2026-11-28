/**
 * Membership routes (M3, plan sections 2 and 5).
 *
 * - Identity comes only from the session. Prices, plans and grants come only
 *   from the server config (membership-config.mjs); the body names a plan id
 *   and nothing else is read from it.
 * - Checkout and trial need a signed-in, email-verified, profile-completed
 *   user (level browse). Checkout creates a pending membership_order priced by
 *   the server and its world_payment_links row; payment is granted only by the
 *   signed webhook. Live checkout stays off until a NervixPay test-mode round
 *   trip confirms payment_link_id and refund semantics (plan section 10, M3).
 * - POST /memberships/demo/pay is the local demo adapter: in a test run or a
 *   loopback devCode run, for this machine only, never in the public demo or
 *   live mode, it signs a paid event for the caller's own test order with the
 *   process's local secret and hands it to the same webhook dispatcher.
 * - POST /memberships/demo is the public demo membership (see publicDemoGrant).
 * - Membership orders live in their own table, so the goods demo routes
 *   (/orders/:id/events, /fulfil, /refund) can never reach them (C1).
 */

import { randomBytes } from "node:crypto";
import { LEVELS, atLeast, resolveLevel, AccessError } from "../entitlement.mjs";
import { planById, publicPlans, publicDemoMembershipsEnabled } from "../membership-config.mjs";
import { resolveMembership, ignoresTestRows } from "../membership.mjs";
import { livePaymentsAllowed } from "../payments-config.mjs";
import { signEvent } from "../payments-webhook.mjs";
import { createCheckout as demoCheckout } from "../nervixpay.demo.mjs";
import { notFromThisMachine } from "../local-only.mjs";
import { createWriteLimiter } from "../write-limiter.mjs";
import { resolveUser, requireStore } from "./guards.mjs";
import { httpResponse } from "./http.mjs";
import { membershipConfigOf, paymentsWebhookOf, plansSynced } from "./membership-context.mjs";

/** Membership writes per session user per window (checkout, trial, cancel, demo grants). */
export const MEMBERSHIP_WRITES_PER_WINDOW = 10;
export const MEMBERSHIP_WRITE_WINDOW_MS = 60_000;
const ORDER_ID_BYTES = 9;
const MINUTE_MS = 60_000;
const BASE_UNITS_PER_CENT = 10_000; // USDC has 6 decimals
const CONFLICT = 409;

const conflict = (error, extra = {}) => httpResponse(CONFLICT, Object.freeze({ error, ...extra }));

async function requireSessionUser(ctx, params) {
  const user = await resolveUser(ctx, params);
  if (!user) throw new AccessError("sign in first", "unauthorized");
  return user;
}

/** Signed in, email verified, profile completed (level browse or above). */
async function requireBuyer(ctx, params) {
  const user = await requireSessionUser(ctx, params);
  if (!user.emailVerified) throw new AccessError("verify your email first", "email_unverified");
  if (!atLeast(resolveLevel({ user }), LEVELS.BROWSE)) throw new AccessError("complete your profile first", "insufficient_level");
  return user;
}

function requirePlan(config, body) {
  const plan = planById(config, body?.plan ?? body?.planId);
  if (!plan) {
    const error = new Error("unknown plan");
    error.name = "unknown_plan";
    throw error;
  }
  return plan;
}

const orderView = (order) => Object.freeze({
  id: order.id, plan: order.planId, priceMinor: order.priceMinor, currency: order.currency,
  network: order.network, state: order.state, isTest: order.isTest,
});

/**
 * The demo checkout handle; the URL is a non-resolving .invalid placeholder.
 * It expires when the server expires the order (one config value), so a handle
 * is never shown as expired while the server still keeps the order pending.
 */
const checkoutView = (order, paymentLinkId, ttlMinutes) => {
  const handle = demoCheckout({ id: order.id, totalMinor: order.priceMinor, currency: order.currency }, Date.parse(order.createdAt), { ttlMs: ttlMinutes * MINUTE_MS });
  return Object.freeze({ ...handle, paymentLinkId, payeeId: null });
};

export function createMembershipRoutes(ctx) {
  const { db, publicDemo = false } = ctx;
  const env = ctx.env ?? process.env;
  const now = ctx.clock?.now ?? Date.now;
  const config = membershipConfigOf(ctx);
  const writes = createWriteLimiter({ limit: MEMBERSHIP_WRITES_PER_WINDOW, windowMs: MEMBERSHIP_WRITE_WINDOW_MS, now });
  const live = () => livePaymentsAllowed(env);

  function spend(user) {
    if (!writes.take(user.id)) throw new AccessError("too many membership requests; try again in a minute", "cap_reached");
  }

  const membershipOf = (rows) => resolveMembership(rows, { now: now(), graceDays: config.graceDays, ignoreTest: ignoresTestRows(env) });

  /** The buyer's fresh pending order, after expiring one older than the checkout TTL. */
  async function freshPending(userId) {
    const pending = await db.store.pendingMembershipOrder(userId);
    if (!pending) return null;
    if (now() - Date.parse(pending.createdAt) < config.checkoutTtlMinutes * MINUTE_MS) return pending;
    await db.store.expireMembershipOrder(pending.id);
    return null;
  }

  async function checkoutResponse(order) {
    const link = await db.store.paymentLinkFor("membership", order.id);
    return { order: orderView(order), checkout: checkoutView(order, link?.paymentLinkId ?? null, config.checkoutTtlMinutes) };
  }

  /** C1/H2: the demo adapter runs only where demo payments may be settled, for this machine's own client. */
  function requireLocalDemo(params) {
    const { demoSecret } = paymentsWebhookOf(ctx);
    if (live() || publicDemo || !demoSecret) throw new AccessError("demo membership payments are disabled on this server", "demo_only");
    if (notFromThisMachine(params?.req)) throw new AccessError("demo membership payments are settled only for this machine", "demo_only");
    return demoSecret;
  }

  return {
    "GET /memberships/plans": () => ({ plans: publicPlans(config), graceDays: config.graceDays }),

    "GET /me/membership": async (_b, params) => {
      const user = await requireSessionUser(ctx, params);
      requireStore(ctx);
      const membership = membershipOf(await db.store.listMembershipRows(user.id));
      const pending = await db.store.pendingMembershipOrder(user.id);
      return { ...membership, pendingOrder: pending ? orderView(pending) : null };
    },

    "POST /memberships/checkout": async (body, params) => {
      const user = await requireBuyer(ctx, params);
      requireStore(ctx);
      const plan = requirePlan(config, body);
      if (live()) throw new AccessError("live membership checkout is not enabled yet", "live_checkout_disabled");
      spend(user);
      await plansSynced(ctx);
      const pending = await freshPending(user.id);
      if (pending && pending.planId === plan.id) return checkoutResponse(pending);
      if (pending) return conflict("pending_order_exists", { order: orderView(pending) });
      const id = `mo_${randomBytes(ORDER_ID_BYTES).toString("hex")}`;
      const created = await db.store.createMembershipOrder({ id, buyerId: user.id, plan, isTest: true, paymentLinkId: `demo_link_${id}` });
      if (created.conflict) return conflict("pending_order_exists", { order: orderView(created.conflict) });
      return checkoutResponse(created.order);
    },

    "POST /memberships/trial": async (body, params) => {
      const user = await requireBuyer(ctx, params);
      requireStore(ctx);
      const plan = requirePlan(config, body);
      if (plan.trialDays === 0) throw new AccessError("there is no free month for this plan", "trial_unavailable");
      spend(user);
      await plansSynced(ctx);
      const result = await db.store.grantTrial({ userId: user.id, plan, now: now(), isTest: !live() });
      if (result.error) return conflict(result.error);
      return { windows: result.windows, membership: membershipOf(await db.store.listMembershipRows(user.id)) };
    },

    "POST /memberships/cancel": async (_body, params) => {
      const user = await requireSessionUser(ctx, params);
      requireStore(ctx);
      spend(user);
      const result = await db.store.cancelMembership(user.id);
      return { ...result, membership: membershipOf(await db.store.listMembershipRows(user.id)) };
    },

    "POST /memberships/demo/pay": async (body, params) => {
      const secret = requireLocalDemo(params);
      const user = await requireSessionUser(ctx, params);
      requireStore(ctx);
      const order = typeof body?.orderId === "string" ? await db.store.getMembershipOrder(body.orderId) : null;
      // Someone else's order, or a live one, looks exactly like a missing one.
      if (!order || order.buyerId !== user.id || !order.isTest) return httpResponse(404, Object.freeze({ error: "not_found" }));
      const link = await db.store.paymentLinkFor("membership", order.id);
      const payload = {
        event: "payment.paid", orderId: `demo_${order.id}`, paymentLinkId: link?.paymentLinkId ?? null,
        network: order.network, currencyToken: order.currency,
        amountReceivedBaseUnits: String(order.priceMinor * BASE_UNITS_PER_CENT),
        transactionId: `demo_tx_${randomBytes(ORDER_ID_BYTES).toString("hex")}`,
        paidAt: new Date(now()).toISOString(), test: true,
      };
      const signed = signEvent(payload, secret, Math.floor(now() / 1000));
      return paymentsWebhookOf(ctx).handler.handle(signed.raw, signed.headers);
    },

    "POST /memberships/demo": async (body, params) => publicDemoGrant(body, params),
  };

  /**
   * The public demo membership (Dan: a new player on the public link can "take
   * a demo membership"). Safe on the open internet because:
   * - it runs only in public demo mode with NERVIX_PUBLIC_DEMO_MEMBERSHIPS=1
   *   (default off), where live payments cannot be configured
   *   (publicDemoRefusals) and the database must be a "demo" one;
   * - no money moves: no order, no payment link, nothing the webhook or any
   *   refund can touch; the rows are source='demo', is_test=true, so they are
   *   ignored whenever NERVIXPAY_MODE=live (T8) and never chain into a paid
   *   window (renewals chain only over rows with the same test flag);
   * - once per user (locked check plus a unique index per kind), for a
   *   signed-in, verified, profile-completed public account; per-client rate
   *   limit (PUBLIC_DEMO_LIMITED) plus the per-user write budget;
   * - the build level it grants opens nothing by itself: every house and
   *   merchant write still needs a verified merchant owned by the user, which
   *   only an admin can grant, and the public demo has no admins.
   */
  async function publicDemoGrant(body, params) {
    if (!publicDemo) throw new AccessError("demo memberships exist only in the public demo", "public_demo_only");
    if (!publicDemoMembershipsEnabled(env)) throw new AccessError("demo memberships are switched off", "demo_memberships_disabled");
    if (live() || ignoresTestRows(env)) throw new AccessError("demo memberships never run with live payments", "demo_memberships_disabled");
    const user = await requireBuyer(ctx, params);
    requireStore(ctx);
    const plan = requirePlan(config, body);
    spend(user);
    await plansSynced(ctx);
    const result = await db.store.grantPublicDemoMembership({ userId: user.id, plan, now: now(), days: config.publicDemo.days });
    if (result.error) return conflict(result.error);
    return { demo: true, windows: result.windows, membership: membershipOf(await db.store.listMembershipRows(user.id)) };
  }
}
