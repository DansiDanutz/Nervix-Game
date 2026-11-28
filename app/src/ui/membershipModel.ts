/**
 * Pure rules for the Membership panel (M3). No React, no DOM.
 *
 * Everything shown comes from the server: prices from GET /memberships/plans,
 * status and build access from GET /me/membership and GET /me. The flows only
 * sequence server calls; they never decide a price, a plan or an entitlement.
 */
import type { Membership, MembershipOrder, MembershipPlan, PlanId } from "../net/api/membership";

const CENTS = 100;
const MONTH_DAYS = Object.freeze({ min: 28, max: 31 });
const TRIAL_USED = "trial_used";

/** The server's machine-readable refusal code (ApiError.code), read structurally so node tests need no bundler. */
const codeOf = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code;
  return error instanceof Error && typeof code === "string" ? code : null;
};

const DAY_FORMAT = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

/** "Feb 14, 2027" (UTC), or "" when there is no valid date. */
export function formatDay(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? "" : DAY_FORMAT.format(ms);
}

const periodLabel = (days: number) => (days >= MONTH_DAYS.min && days <= MONTH_DAYS.max ? "month" : `${days} days`);

/** The server price as text: "$0 / month", or "$7.99 USDC / month". */
export function priceLabel(plan: MembershipPlan): string {
  if (plan.priceMinor === 0) return `$0 / ${periodLabel(plan.periodDays)}`;
  return `$${(plan.priceMinor / CENTS).toFixed(2)} ${plan.currency} / ${periodLabel(plan.periodDays)}`;
}

export type StatusTone = "none" | "active" | "grace" | "ended";

export interface StatusView {
  readonly label: string;
  readonly detail: string;
  readonly tone: StatusTone;
  readonly test: boolean;
}

const isLive = (m: Membership) => m.status === "trial" || m.status === "active";

function liveDetail(m: Membership): string {
  const day = formatDay(m.endsAt);
  if (m.cancelAtPeriodEnd) return `Ends on ${day}.`;
  return m.status === "trial" ? `Renews on ${day}.` : `Paid through ${day}.`;
}

/** What the panel says about the server's membership status. */
export function statusView(m: Membership): StatusView {
  const view = (label: string, detail: string, tone: StatusTone) => Object.freeze({ label, detail, tone, test: m.test });
  switch (m.status) {
    case "trial": return view("Active · first month free", liveDetail(m), "active");
    case "active": return view("Active", liveDetail(m), "active");
    case "grace": return view("Grace period", `Ended on ${formatDay(m.endsAt)}. Renew by ${formatDay(m.graceEndsAt)}; building is paused until then.`, "grace");
    case "lapsed": return view("Lapsed", `Ended on ${formatDay(m.endsAt)}. Choose a plan to build again.`, "ended");
    case "revoked": return view("Revoked", "This membership was refunded or revoked.", "ended");
    default: return view("Free", "Explore and browse for free.", "none");
  }
}

/** The plan the server says is current: a live plan, else Free. */
export const isCurrentPlan = (m: Membership, id: PlanId) => (isLive(m) ? m.plan === id : id === "free");
export const canCancel = (m: Membership) => isLive(m) && !m.cancelAtPeriodEnd;
export const canPayNext = (m: Membership) => m.plan !== "free" && ((isLive(m) && !m.cancelAtPeriodEnd) || m.status === "grace");

const REFUSALS: Readonly<Record<string, string>> = Object.freeze({
  unauthorized: "Sign in to choose a plan.",
  email_unverified: "Verify your email first.",
  insufficient_level: "Complete your profile first.",
  trial_used: "You have already used the free first month for this plan.",
  pending_order_exists: "Another payment is pending. Finish it or wait for it to expire.",
  live_checkout_disabled: "Paid checkout is not open yet.",
  demo_only: "Payments are not open on this server yet.",
  cap_reached: "Too many membership requests. Try again in a minute.",
});

/** A user-facing explanation of a refused request. */
export function refusalMessage(error: unknown): string {
  const code = codeOf(error);
  if (code && REFUSALS[code]) return REFUSALS[code];
  return error instanceof Error ? error.message : "Something went wrong.";
}

/** The server calls the flows use (injected, so they can be tested without a network). */
export interface MembershipCalls {
  startTrial: (plan: PlanId) => Promise<Membership>;
  membershipCheckout: (plan: PlanId) => Promise<MembershipOrder | null>;
  payMembershipDemo: (orderId: string) => Promise<unknown>;
  myMembership: () => Promise<Membership>;
}

/** Checkout priced by the server, settled by the demo adapter's signed webhook, then the server's view. */
async function checkoutAndSettle(calls: MembershipCalls, plan: PlanId): Promise<Membership> {
  const order = await calls.membershipCheckout(plan);
  if (!order) throw new Error("the server returned no order");
  await calls.payMembershipDemo(order.id);
  return calls.myMembership();
}

/** Choose a plan: its free first month when the server still offers one, else a paid checkout. */
export async function choosePlan(calls: MembershipCalls, plan: MembershipPlan): Promise<Membership> {
  if (plan.trialDays > 0) {
    try {
      return await calls.startTrial(plan.id);
    } catch (error) {
      if (codeOf(error) !== TRIAL_USED) throw error;
    }
  }
  return checkoutAndSettle(calls, plan.id);
}

/** Pay for the next period of the current plan (it chains after the period already granted). */
export const payNextPeriod = (calls: MembershipCalls, plan: PlanId) => checkoutAndSettle(calls, plan);

export interface BuildUnlock {
  readonly level: string;
  /** The provisioned house id, when the server allocated one. */
  readonly house: string | null;
  /** The server's refusal code for provisioning (for example not_merchant). */
  readonly refusal: string | null;
}

interface BuildCalls {
  me: () => Promise<{ level: string }>;
  provision: () => Promise<{ property: { id: string } | null }>;
}

/** After a membership change: the server's level, and at build the existing house provisioning. */
export async function unlockBuild(calls: BuildCalls): Promise<BuildUnlock> {
  const { level } = await calls.me();
  if (level !== "build") return Object.freeze({ level, house: null, refusal: null });
  try {
    const { property } = await calls.provision();
    return Object.freeze({ level, house: property?.id ?? null, refusal: null });
  } catch (error) {
    const code = codeOf(error);
    if (code) return Object.freeze({ level, house: null, refusal: code });
    throw error;
  }
}
