/**
 * Membership state, pure (M3, plan sections 2.3 and 4.1). No I/O.
 *
 * - resolveMembership turns a user's entitlement rows into a status (none,
 *   trial, active, grace, lapsed, revoked), a plan (free, creator, merchant,
 *   both), whether the merchant kind grants the `build` level, and the
 *   creator capability flags (defined now for M12; nothing reads them yet).
 * - nextWindowStart chains renewals: a new window starts at the latest end of
 *   a live window of the same kind and test flag, or now.
 * - decideMembershipEvent is the 4.1 event table for a resolved membership
 *   order: which action the webhook takes and with which status.
 */

export const MEMBERSHIP_KINDS = Object.freeze(["creator_membership", "merchant_membership"]);
const CREATOR = "creator_membership";
const MERCHANT = "merchant_membership";

/** What a creator member may do (M12 Creator Asset Market). Flags only: no route checks them yet. */
export const CREATOR_CAPABILITIES = Object.freeze(["market.list_assets", "market.receive_payouts"]);

const DAY_MS = 86_400_000;
const toMs = (value) => (value === null || value === undefined ? null : new Date(value).getTime());
const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());

/** T8: with NERVIXPAY_MODE=live (any case), demo and test rows are never honoured. */
export const ignoresTestRows = (env = process.env) => String(env?.NERVIXPAY_MODE ?? "").trim().toLowerCase() === "live";

const isTestRow = (r) => r.isTest === true || r.source === "demo";

/** The membership rows that count: right kind, honoured in this mode. */
function countedRows(rows, ignoreTest) {
  return (rows ?? []).filter((r) => MEMBERSHIP_KINDS.includes(r.kind) && !(ignoreTest && isTestRow(r)));
}

/** End of the contiguous chain that contains `now`, or null when no window is live. */
function chainEnd(windows, now) {
  let end = null;
  for (const w of windows) if (w.start <= now && now < w.end) end = Math.max(end ?? w.end, w.end);
  if (end === null) return null;
  let grew = true;
  while (grew) {
    grew = false;
    for (const w of windows) {
      if (w.start <= end && w.end > end) {
        end = w.end;
        grew = true;
      }
    }
  }
  return end;
}

/** One kind's state at `now`. */
function kindState(rows, kind, now, graceMs) {
  const mine = rows.filter((r) => r.kind === kind);
  if (mine.length === 0) return { state: "none" };
  const valid = mine.filter((r) => !r.revokedAt);
  const windows = valid.map((r) => ({ start: toMs(r.startsAt), end: toMs(r.endsAt), row: r }));
  const end = chainEnd(windows, now);
  if (end !== null) {
    const current = windows.filter((w) => w.start <= now && now < w.end);
    const trial = current.every((w) => w.row.source === "trial");
    const last = windows.filter((w) => w.end === end).map((w) => w.row)[0];
    return { state: trial ? "trial" : "active", endsAt: end, source: current[0].row.source, cancelled: Boolean(last?.cancelledAt), test: current.some((w) => isTestRow(w.row)) };
  }
  const ended = windows.filter((w) => w.end <= now).map((w) => w.end);
  if (ended.length === 0) return { state: valid.length === 0 ? "revoked" : "none" };
  const lastEnd = Math.max(...ended);
  const test = windows.some((w) => w.end === lastEnd && isTestRow(w.row));
  if (now < lastEnd + graceMs) return { state: "grace", endsAt: lastEnd, graceEndsAt: lastEnd + graceMs, test };
  return { state: "lapsed", endsAt: lastEnd, test };
}

const STATUS_ORDER = Object.freeze(["active", "trial", "grace", "lapsed", "revoked", "none"]);
const LIVE = Object.freeze(["active", "trial"]);

function planOf(creatorLive, merchantLive) {
  if (creatorLive && merchantLive) return "both";
  if (merchantLive) return "merchant";
  if (creatorLive) return "creator";
  return "free";
}

/**
 * The membership for `rows` at `now`. Grace keeps the plan for display but
 * never grants build (edits stop). `ignoreTest` drops demo and test rows.
 */
export function resolveMembership(rows, { now = Date.now(), graceDays = 14, ignoreTest = false } = {}) {
  const counted = countedRows(rows, ignoreTest);
  const graceMs = graceDays * DAY_MS;
  const creator = kindState(counted, CREATOR, now, graceMs);
  const merchant = kindState(counted, MERCHANT, now, graceMs);
  const states = [creator, merchant];
  const status = STATUS_ORDER.find((s) => states.some((k) => k.state === s));
  const creatorLive = LIVE.includes(creator.state);
  const merchantLive = LIVE.includes(merchant.state);
  const inGrace = (k) => k.state === "grace";
  const shown = planOf(creatorLive || (status === "grace" && inGrace(creator)), merchantLive || (status === "grace" && inGrace(merchant)));
  const primary = states.filter((k) => k.state === status);
  const endsAt = primary.length && primary[0].endsAt !== undefined ? Math.min(...primary.map((k) => k.endsAt)) : null;
  const graceEndsAt = status === "grace" ? Math.min(...primary.map((k) => k.graceEndsAt)) : null;
  return Object.freeze({
    status,
    plan: shown,
    build: merchantLive,
    endsAt: iso(endsAt),
    graceEndsAt: iso(graceEndsAt),
    source: primary.find((k) => k.source)?.source ?? null,
    cancelAtPeriodEnd: LIVE.includes(status) && primary.every((k) => k.cancelled),
    // Display only: the shown membership comes from demo or test rows (never honoured in live mode).
    test: primary.some((k) => k.test === true),
    kinds: Object.freeze({ creator: creator.state, merchant: merchant.state }),
    creator: Object.freeze({ member: creatorLive, capabilities: creatorLive ? CREATOR_CAPABILITIES : Object.freeze([]) }),
  });
}

/** Where a new window of `kind` starts: the latest end of a live window with the same test flag, else now (ms). */
export function nextWindowStart(rows, kind, { now = Date.now(), isTest = false } = {}) {
  const ends = (rows ?? [])
    .filter((r) => r.kind === kind && !r.revokedAt && Boolean(r.isTest) === Boolean(isTest))
    .map((r) => toMs(r.endsAt))
    .filter((end) => end > now);
  return ends.length ? Math.max(...ends) : now;
}

const USDC_DECIMALS = 6;
const CENT_DECIMALS = 2;
const BASE_UNITS = /^\d{1,30}$/;
const DECIMAL = /^(\d{1,12})(?:\.(\d{1,18}))?$/;

/** The paid amount in cents, floored (randomised dust above the price is not money owed back), or null. */
export function paidAmountMinor(event) {
  const base = event?.amountReceivedBaseUnits;
  if (typeof base === "string" && BASE_UNITS.test(base)) return Number(BigInt(base) / 10n ** BigInt(USDC_DECIMALS - CENT_DECIMALS));
  const match = typeof event?.amountReceived === "string" ? DECIMAL.exec(event.amountReceived) : null;
  if (!match) return null;
  const cents = (match[2] ?? "").padEnd(CENT_DECIMALS, "0").slice(0, CENT_DECIMALS);
  return Number(match[1]) * 100 + Number(cents);
}

export const PAID = "payment.paid";
export const REFUNDED = "payment.refunded"; // assumed name: confirm in the NervixPay test-mode round trip
export const CLOSED = Object.freeze(["payment.expired", "payment.failed"]); // assumed names, as above
export const KNOWN_EVENTS = Object.freeze([PAID, REFUNDED, ...CLOSED]);

/** True when a paid event matches the link it resolved through (underpayment, asset or test flag differ: false). */
function matchesLink(link, event) {
  return Number.isInteger(event.amountMinor) && event.amountMinor >= link.expectedMinor
    && event.currency === link.currency && event.network === link.network && event.isTest === link.isTest;
}

/**
 * The 4.1 table for a known event on a membership order:
 * { action, status, ignored?, refundQueue? }. refundQueue marks a payment the
 * server keeps with no entitlement (a double or late payment): its audit row
 * carries refundQueue so an admin refunds it. Actions: grant, mismatch, double_payment,
 * ignore_late_paid, refund_paid, refund_of_duplicate, refund_pending, expire,
 * record. A refund revokes only when it refunds the transaction that granted
 * the order (`order.paidTransactionId`); a refund naming another transaction,
 * or none, is a refunded double payment: recorded and audited, nothing revoked.
 */
export function decideMembershipEvent({ order, link, event }) {
  if (event.type === PAID) {
    if (!matchesLink(link, event)) return { action: "mismatch", status: 422 };
    if (order.state === "pending") return { action: "grant", status: 200 };
    // Money received with no entitlement in return: both go to the admin refund queue.
    if (order.state === "paid") return { action: "double_payment", status: 200, refundQueue: true };
    return { action: "ignore_late_paid", status: 200, ignored: true, refundQueue: true };
  }
  if (event.type === REFUNDED) {
    if (order.state === "paid") {
      const granting = Boolean(order.paidTransactionId) && event.transactionId === order.paidTransactionId;
      return granting ? { action: "refund_paid", status: 200 } : { action: "refund_of_duplicate", status: 200, ignored: true };
    }
    if (order.state === "pending") return { action: "refund_pending", status: 200 };
    return { action: "record", status: 200, ignored: true };
  }
  if (order.state === "pending") return { action: "expire", status: 200 };
  return { action: "record", status: 200, ignored: true };
}
