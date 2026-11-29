/**
 * Memberships (M3, migration 024): plans, membership orders, payment links,
 * entitlement windows. Methods run with `this` bound to a PostgresStore.
 *
 * Every write that changes a user's entitlements runs in one transaction that
 * first locks the buyer's `users` row (SELECT ... FOR UPDATE), so concurrent
 * renewals, trials and grants for one user are serialized: a renewal reads the
 * windows the previous one wrote and chains after it.
 */

import { MEMBERSHIP_KINDS, nextWindowStart } from "../membership.mjs";
import { memberMerchantId } from "../provision.mjs";
import { ensureMemberMerchant } from "./deed.mjs";

const DAY_MS = 86_400_000;
const UNIQUE_VIOLATION = "23505";
const ROW_LIMIT = 200;

const rowOf = (r) => Object.freeze({
  kind: r.kind, plan: r.ref, membershipOrderId: r.membership_order_id, startsAt: r.starts_at?.toISOString() ?? null,
  endsAt: r.ends_at?.toISOString() ?? null, revokedAt: r.revoked_at?.toISOString() ?? null,
  cancelledAt: r.cancelled_at?.toISOString() ?? null, source: r.source, isTest: r.is_test,
});

const orderOf = (r) => r && Object.freeze({
  id: r.id, buyerId: r.buyer_id, planId: r.plan_id, priceMinor: r.price_minor, currency: r.currency,
  network: r.network, isTest: r.is_test, state: r.state, createdAt: r.created_at.toISOString(),
  paidTransactionId: r.paid_transaction_id ?? null,
});

const linkOf = (r) => r && Object.freeze({
  paymentLinkId: r.payment_link_id, subjectKind: r.subject_kind, subjectId: r.subject_id,
  expectedMinor: r.expected_minor, currency: r.currency, network: r.network, isTest: r.is_test,
});

/** Runs `fn(client)` in a transaction; rolls back on any error. */
async function inTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const lockUser = (client, userId) => client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);

async function membershipRows(db, userId) {
  const { rows } = await db.query(
    `SELECT kind, ref, membership_order_id, starts_at, ends_at, revoked_at, cancelled_at, source, is_test
       FROM entitlements WHERE user_id = $1 AND kind = ANY($2::text[])
      ORDER BY ends_at DESC LIMIT $3`,
    [userId, MEMBERSHIP_KINDS, ROW_LIMIT],
  );
  return rows.map(rowOf);
}

async function audit(db, action, subject, detail) {
  await db.query("INSERT INTO audit_events (actor_id, action, subject, detail) VALUES (NULL, $1, $2, $3)", [action, subject, JSON.stringify(detail)]);
}

/**
 * Inserts one window per grant kind, chained after the live windows with the
 * same test flag; a merchant grant also ensures the member's merchant record.
 */
async function insertWindows(client, { userId, planId, grants, rows, now, days, source, isTest, orderId = null, eventKey }) {
  const written = [];
  for (const kind of grants) {
    const start = nextWindowStart(rows, kind, { now, isTest });
    const end = start + days * DAY_MS;
    await client.query(
      `INSERT INTO entitlements (user_id, kind, ref, membership_order_id, starts_at, ends_at, source, is_test, source_event_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [userId, kind, planId, orderId, new Date(start), new Date(end), source, isTest, `${eventKey}:${kind}`],
    );
    written.push({ kind, startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() });
  }
  // Plan 2.2: a merchant membership grant gives a member without one a pending merchant record (M4).
  if (grants.includes("merchant_membership")) await ensureMemberMerchant(client, userId, memberMerchantId(userId));
  return written;
}

/** CAS on a membership order's state; true when it moved. */
async function moveOrder(client, id, from, to) {
  const { rowCount } = await client.query("UPDATE membership_orders SET state = $3, updated_at = now() WHERE id = $1 AND state = $2", [id, from, to]);
  return rowCount === 1;
}

/** CAS pending -> paid, recording the granting transaction; true when it moved. */
async function markPaid(client, id, transactionId) {
  const { rowCount } = await client.query(
    "UPDATE membership_orders SET state = 'paid', paid_transaction_id = $2, updated_at = now() WHERE id = $1 AND state = 'pending'",
    [id, transactionId ?? null]);
  return rowCount === 1;
}

export const membershipMethods = Object.freeze({
  /** Upserts the plan rows from the server config (the price authority). */
  async syncMembershipPlans(plans) {
    for (const p of plans) {
      await this.pool.query(
        `INSERT INTO membership_plans (id, name, grants, price_minor, currency, network, period_days, trial_days, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, grants = excluded.grants, price_minor = excluded.price_minor,
           currency = excluded.currency, network = excluded.network, period_days = excluded.period_days,
           trial_days = excluded.trial_days, active = true`,
        [p.id, p.name, [...p.grants], p.priceMinor, p.currency, p.network, p.periodDays, p.trialDays],
      );
    }
  },

  /** The user's membership entitlement rows (newest end first); preloaded onto the session user. */
  async listMembershipRows(userId) {
    if (!userId) return [];
    return membershipRows(this.pool, userId);
  },

  async getMembershipOrder(id) {
    const { rows } = await this.pool.query("SELECT * FROM membership_orders WHERE id = $1", [id]);
    return orderOf(rows[0]) ?? null;
  },

  async pendingMembershipOrder(buyerId) {
    const { rows } = await this.pool.query("SELECT * FROM membership_orders WHERE buyer_id = $1 AND state = 'pending'", [buyerId]);
    return orderOf(rows[0]) ?? null;
  },

  async getPaymentLink(paymentLinkId) {
    if (typeof paymentLinkId !== "string" || !paymentLinkId) return null;
    const { rows } = await this.pool.query("SELECT * FROM world_payment_links WHERE payment_link_id = $1", [paymentLinkId]);
    return linkOf(rows[0]) ?? null;
  },

  async paymentLinkFor(subjectKind, subjectId) {
    const { rows } = await this.pool.query("SELECT * FROM world_payment_links WHERE subject_kind = $1 AND subject_id = $2", [subjectKind, subjectId]);
    return linkOf(rows[0]) ?? null;
  },

  /**
   * A pending order and its payment link, priced from `plan` (server config).
   * Returns { order } or { conflict: <the existing pending order> } when the
   * buyer already has one (unique pending index).
   */
  async createMembershipOrder({ id, buyerId, plan, isTest, paymentLinkId }) {
    try {
      return await inTransaction(this.pool, async (client) => {
        const { rows } = await client.query(
          `INSERT INTO membership_orders (id, buyer_id, plan_id, price_minor, currency, network, is_test)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [id, buyerId, plan.id, plan.priceMinor, plan.currency, plan.network, isTest],
        );
        await client.query(
          `INSERT INTO world_payment_links (payment_link_id, subject_kind, subject_id, expected_minor, currency, network, is_test)
           VALUES ($1, 'membership', $2, $3, $4, $5, $6)`,
          [paymentLinkId, id, plan.priceMinor, plan.currency, plan.network, isTest],
        );
        return { order: orderOf(rows[0]) };
      });
    } catch (error) {
      if (error?.code !== UNIQUE_VIOLATION) throw error;
      return { conflict: await this.pendingMembershipOrder(buyerId) };
    }
  },

  /** CAS pending -> expired (a stale checkout or a cancel); true when it moved. */
  async expireMembershipOrder(id) {
    return moveOrder(this.pool, id, "pending", "expired");
  },

  /** Audit for a webhook rejection or an ignored event: event id and code only. */
  async auditPaymentEvent(action, subject, detail) {
    await audit(this.pool, action, subject, detail);
  },

  /**
   * One webhook event on a membership order, in one transaction (4.1 table).
   * `decide(order)` maps the locked order to { action, status, ignored? };
   * `planFor(planId)` gives the order's plan from the server config.
   * Returns { status, body }. A mismatch rolls back and is audited only, so a
   * later valid delivery is not taken for a duplicate.
   */
  async applyMembershipEvent({ event, link, decide, planFor, now }) {
    const outcome = await inTransaction(this.pool, async (client) => {
      const found = await client.query("SELECT * FROM membership_orders WHERE id = $1", [link.subjectId]);
      const unlocked = orderOf(found.rows[0]);
      if (!unlocked) return { status: 422, body: { error: "unknown_link" }, audit: "membership.unknown_link" };
      await lockUser(client, unlocked.buyerId);
      const order = orderOf((await client.query("SELECT * FROM membership_orders WHERE id = $1 FOR UPDATE", [link.subjectId])).rows[0]);
      const decision = decide(order);
      if (decision.action === "mismatch") return { status: 422, body: { error: "mismatch" }, audit: "membership.mismatch", subject: order.id };
      const stored = await client.query(
        `INSERT INTO payment_events (event_id, order_id, type, payload, payment_link_id, payload_hash, signature_t)
         VALUES ($1, NULL, $2, $3, $4, $5, $6) ON CONFLICT (event_id) DO NOTHING RETURNING event_id`,
        [event.eventId, event.type, JSON.stringify(event.payload), link.paymentLinkId, event.payloadHash, event.signatureT],
      );
      if (stored.rowCount === 0) return { status: 200, body: { duplicate: true } };
      const body = await applyDecision(client, { decision, order, plan: planFor(order.planId), event, now });
      const detail = decision.refundQueue ? { eventId: event.eventId, refundQueue: true } : { eventId: event.eventId };
      await audit(client, `membership.${decision.action}`, order.id, detail);
      return { status: decision.status, body };
    });
    if (outcome.audit) await audit(this.pool, outcome.audit, outcome.subject ?? link.paymentLinkId, { eventId: event.eventId, code: outcome.body.error });
    return { status: outcome.status, body: outcome.body };
  },

  /**
   * The free first month for each kind of `plan`, once per user per kind and
   * test flag: a test trial is never honoured in live mode (T8), so it must not
   * use up the real one. Returns { windows } or { error }.
   */
  async grantTrial({ userId, plan, now, isTest }) {
    try {
      return await inTransaction(this.pool, async (client) => {
        await lockUser(client, userId);
        const rows = await membershipRows(client, userId);
        const used = rows.some((r) => r.source === "trial" && r.isTest === Boolean(isTest) && plan.grants.includes(r.kind));
        if (used) return { error: "trial_used" };
        const windows = await insertWindows(client, {
          userId, planId: plan.id, grants: plan.grants, rows, now, days: plan.trialDays, source: "trial", isTest, eventKey: `trial${isTest ? ":test" : ""}:${userId}`,
        });
        await audit(client, "membership.trial", userId, { plan: plan.id });
        return { windows };
      });
    } catch (error) {
      if (error?.code === UNIQUE_VIOLATION) return { error: "trial_used" };
      throw error;
    }
  },

  /** A public demo membership: no order, source 'demo', is_test; one per user. Returns { windows } or { error }. */
  async grantPublicDemoMembership({ userId, plan, now, days }) {
    try {
      return await inTransaction(this.pool, async (client) => {
        await lockUser(client, userId);
        const used = await client.query(
          "SELECT 1 FROM entitlements WHERE user_id = $1 AND source = 'demo' AND membership_order_id IS NULL LIMIT 1", [userId]);
        if (used.rowCount > 0) return { error: "demo_membership_used" };
        const windows = await insertWindows(client, {
          userId, planId: plan.id, grants: plan.grants, rows: [], now, days, source: "demo", isTest: true, eventKey: `public_demo:${userId}`,
        });
        await audit(client, "membership.public_demo", userId, { plan: plan.id });
        return { windows };
      });
    } catch (error) {
      if (error?.code === UNIQUE_VIOLATION) return { error: "demo_membership_used" };
      throw error;
    }
  },

  /** Ends the user's memberships at their period end: marks live and future windows, expires a pending order. */
  async cancelMembership(userId) {
    return inTransaction(this.pool, async (client) => {
      await lockUser(client, userId);
      const marked = await client.query(
        `UPDATE entitlements SET cancelled_at = now()
          WHERE user_id = $1 AND kind = ANY($2::text[]) AND revoked_at IS NULL AND ends_at > now() AND cancelled_at IS NULL`,
        [userId, MEMBERSHIP_KINDS],
      );
      const expired = await client.query(
        "UPDATE membership_orders SET state = 'expired', updated_at = now() WHERE buyer_id = $1 AND state = 'pending'", [userId]);
      await audit(client, "membership.cancel", userId, { windows: marked.rowCount, pendingExpired: expired.rowCount });
      return { windows: marked.rowCount, pendingExpired: expired.rowCount };
    });
  },
});

/** Performs a decided action on the locked order; returns the response body. */
async function applyDecision(client, { decision, order, plan, event, now }) {
  switch (decision.action) {
    case "grant": {
      if (!(await markPaid(client, order.id, event.transactionId))) throw new Error("membership order changed under lock");
      const rows = await membershipRows(client, order.buyerId);
      const windows = await insertWindows(client, {
        userId: order.buyerId, planId: order.planId, grants: plan.grants, rows, now, days: plan.periodDays,
        source: order.isTest ? "demo" : "nervixpay", isTest: order.isTest, orderId: order.id, eventKey: event.eventId,
      });
      return { ok: true, order: order.id, state: "paid", windows };
    }
    case "refund_paid":
      await moveOrder(client, order.id, "paid", "refunded");
      await client.query("UPDATE entitlements SET revoked_at = now() WHERE membership_order_id = $1 AND revoked_at IS NULL", [order.id]);
      return { ok: true, order: order.id, state: "refunded" };
    case "refund_pending":
      await moveOrder(client, order.id, "pending", "refunded");
      return { ok: true, order: order.id, state: "refunded" };
    case "expire":
      await moveOrder(client, order.id, "pending", "expired");
      return { ok: true, order: order.id, state: "expired" };
    case "double_payment":
      return { ok: true, order: order.id, state: order.state, doublePayment: true, refundDue: true };
    case "ignore_late_paid":
      return { ignored: true, order: order.id, state: order.state, refundDue: true };
    default:
      return { ignored: true, order: order.id, state: order.state };
  }
}
