/**
 * Memberships (M3, plan sections 2 and 5): plans, the caller's membership,
 * the free first month, checkout, the local demo adapter and cancel.
 *
 * The open-source client is untrusted: it names a plan id and nothing else.
 * Prices, plans, status and build access all come from the server; payment is
 * granted only by the server's signed webhook. Identity is the session, so no
 * userId is ever sent.
 */
import type { Call } from "./http";

export type PlanId = "free" | "creator" | "merchant" | "both";
export type MembershipStatus = "none" | "trial" | "active" | "grace" | "lapsed" | "revoked";

export interface MembershipPlan {
  readonly id: PlanId;
  readonly name: string;
  /** Server price in minor units (USDC cents) per period. */
  readonly priceMinor: number;
  readonly currency: string;
  readonly network: string;
  readonly periodDays: number;
  /** Length of the free first month; 0 when the plan has none. */
  readonly trialDays: number;
}

export interface MembershipPlans {
  readonly plans: readonly MembershipPlan[];
  readonly graceDays: number;
}

export interface MembershipOrder {
  readonly id: string;
  readonly plan: PlanId;
  readonly priceMinor: number;
  readonly currency: string;
  readonly isTest: boolean;
}

export interface Membership {
  readonly status: MembershipStatus;
  readonly plan: PlanId;
  /** Server decision: Merchant or Both active or on its free month. */
  readonly build: boolean;
  readonly endsAt: string | null;
  readonly graceEndsAt: string | null;
  readonly source: string | null;
  readonly cancelAtPeriodEnd: boolean;
  /** Demo or test rows: never honoured with live payments. */
  readonly test: boolean;
  readonly pendingOrder: MembershipOrder | null;
}

const PLAN_IDS: readonly PlanId[] = ["free", "creator", "merchant", "both"];
const STATUSES: readonly MembershipStatus[] = ["none", "trial", "active", "grace", "lapsed", "revoked"];

export const NO_MEMBERSHIP: Membership = Object.freeze({
  status: "none", plan: "free", build: false, endsAt: null, graceEndsAt: null, source: null,
  cancelAtPeriodEnd: false, test: false, pendingOrder: null,
});

type Rec = Record<string, unknown>;
const rec = (value: unknown): Rec => (value && typeof value === "object" ? (value as Rec) : {});
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;
const str = (value: unknown): string | null => (typeof value === "string" && value.length > 0 ? value : null);
const count = (value: unknown): number | null => (Number.isInteger(value) && (value as number) >= 0 ? (value as number) : null);

function parsePlan(value: unknown): MembershipPlan | null {
  const p = rec(value);
  const id = PLAN_IDS.includes(p.id as PlanId) ? (p.id as PlanId) : null;
  const priceMinor = count(p.priceMinor);
  const periodDays = count(p.periodDays);
  const trialDays = count(p.trialDays);
  const name = str(p.name);
  const currency = str(p.currency);
  if (!id || !name || !currency || priceMinor === null || periodDays === null || trialDays === null) return null;
  return Object.freeze({ id, name, priceMinor, currency, network: str(p.network) ?? "", periodDays, trialDays });
}

/** GET /memberships/plans, in server order; malformed entries are dropped, never repaired. */
export function parsePlans(body: unknown): MembershipPlans {
  const b = rec(body);
  const plans = (Array.isArray(b.plans) ? b.plans : []).map(parsePlan).filter((p): p is MembershipPlan => p !== null);
  return Object.freeze({ plans: Object.freeze(plans), graceDays: count(b.graceDays) ?? 0 });
}

function parseOrder(value: unknown): MembershipOrder | null {
  const o = rec(value);
  const id = str(o.id);
  const priceMinor = count(o.priceMinor);
  const currency = str(o.currency);
  if (!id || priceMinor === null || !currency) return null;
  return Object.freeze({ id, plan: oneOf(o.plan, PLAN_IDS, "free"), priceMinor, currency, isTest: o.isTest === true });
}

/** A membership view read defensively: anything unknown is the free, no-build view. */
export function parseMembership(body: unknown): Membership {
  const m = rec(body);
  return Object.freeze({
    status: oneOf(m.status, STATUSES, "none"),
    plan: oneOf(m.plan, PLAN_IDS, "free"),
    build: m.build === true,
    endsAt: str(m.endsAt),
    graceEndsAt: str(m.graceEndsAt),
    source: str(m.source),
    cancelAtPeriodEnd: m.cancelAtPeriodEnd === true,
    test: m.test === true,
    pendingOrder: parseOrder(m.pendingOrder),
  });
}

/** Paid plans (not Free), the ones a player can choose. */
export const paidPlans = (plans: readonly MembershipPlan[]) => plans.filter((p) => p.id !== "free");

export const membershipEndpoints = (call: Call) => ({
  membershipPlans: async () => parsePlans(await call<unknown>("/memberships/plans")),
  myMembership: async () => parseMembership(await call<unknown>("/me/membership")),
  /** The free first month, once per kind (409 trial_used after that). */
  startTrial: async (plan: PlanId) => parseMembership(rec(await call<unknown>("/memberships/trial", { plan })).membership),
  /** A pending, server-priced order; payment is granted only by the signed webhook. */
  membershipCheckout: async (plan: PlanId) => parseOrder(rec(await call<unknown>("/memberships/checkout", { plan })).order),
  /** Local and test runs only: the server's demo adapter signs a paid event for the caller's own test order. */
  payMembershipDemo: (orderId: string) => call<unknown>("/memberships/demo/pay", { orderId }),
  /** Ends the membership at the end of the period already granted. */
  cancelMembership: async () => parseMembership(rec(await call<unknown>("/memberships/cancel", {})).membership),
});
