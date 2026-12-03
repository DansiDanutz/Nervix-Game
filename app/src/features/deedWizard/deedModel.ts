/**
 * Deed wizard view model (M4): which step is done, what the merchant reads,
 * and the plot map, all derived from the server's deed. Pure and frozen; no
 * runtime imports, so Node tests it. Nothing here decides anything: whether a
 * shop may open is the server's publishBlocker, shown, never computed.
 */
import type { Deed, StreetPlot } from "../../net/api/deed";

export const STEPS = ["plot", "name", "interior", "welcome", "open"] as const;
export type Step = (typeof STEPS)[number];
export type StepState = "done" | "todo" | "locked";

export const STEP_TITLES: Readonly<Record<Step, string>> = Object.freeze({
  plot: "Choose your plot",
  name: "Name your shop",
  interior: "Pick the interior",
  welcome: "Write a welcome",
  open: "Open your shop",
});

const HOUR_MS = 3_600_000;

/** A house standing on a plot (held now, or placed for good once opened). */
const placed = (deed: Deed) => Boolean(deed.house?.plotId);

export function stepState(deed: Deed, step: Step): StepState {
  if (step === "plot") return placed(deed) ? "done" : "todo";
  if (!placed(deed)) return "locked";
  switch (step) {
    case "name": return deed.house?.slug ? "done" : "todo";
    case "interior": return deed.profile?.theme ? "done" : "todo";
    case "welcome": return deed.profile?.welcome ? "done" : "todo";
    default: return deed.house?.stage === "open" ? "done" : "todo";
  }
}

/** Draft steps edit an unopened house only; an open house is edited in the house editor. */
export const draftLocked = (deed: Deed) => deed.house?.stage === "open";

const BLOCKERS: Readonly<Record<string, string>> = Object.freeze({
  unverified_merchant: "Your Business passport must be approved first.",
  passport_required: "Your Business passport must be approved first.",
  pilot_account_mismatch: "Use the NervixPay merchant account approved for your founding invite.",
  membership_required: "An active merchant membership is needed to open.",
  insufficient_level: "An active merchant membership is needed to open.",
  plot_required: "Hold a plot first.",
  hold_expired: "Your plot hold ran out. Hold a plot again.",
  suspended: "Your merchant account is suspended.",
  cross_owner: "This house belongs to another merchant.",
});

/** What the "Open your shop" step says; null when the server says it may open. */
export function blockerText(code: string | null): string | null {
  if (code === null) return null;
  return BLOCKERS[code] ?? "Your shop cannot open yet.";
}

/** Whether a blocker is solved in the Business passport panel. */
export const blockerNeedsPassport = (code: string | null) => code === "unverified_merchant" || code === "passport_required" || code === "pilot_account_mismatch";
export const blockerNeedsMembership = (code: string | null) => code === "membership_required" || code === "insufficient_level";

/** The hold line: how long the plot stays the member's (from the server's expiry). */
export function holdText(expiresAt: string, now: number): string {
  const left = Date.parse(expiresAt) - now;
  if (!Number.isFinite(left) || left <= 0) return "Your hold has run out.";
  const hours = Math.floor(left / HOUR_MS);
  return hours >= 1 ? `Held for you for ${hours} more hour${hours === 1 ? "" : "s"}.` : "Held for you for less than an hour.";
}

/** The deep link a shop is shared by. */
export const shopPath = (slug: string) => `/h/${slug}`;

const REFUSALS: Readonly<Record<string, string>> = Object.freeze({
  plot_held: "Another member holds this plot now. Choose another one.",
  plot_taken: "A house already stands on this plot.",
  already_holding: "Release your other plot first.",
  already_housed: "Your house already stands on a plot.",
  unknown_plot: "That plot cannot be held.",
  no_hold: "You do not hold that plot.",
  slug_taken: "Another shop uses this address. Try another.",
  invalid_slug: "Use 3 to 48 letters, digits and single hyphens.",
  invalid_profile: "Check the text: plain words only, within the length shown.",
  house_open: "Your shop is open: edit it in the house editor.",
  cap_reached: "Too many tries. Wait a few minutes and try again.",
  demo_disabled: "Building a shop is not available in the demo.",
  ...BLOCKERS,
});

/**
 * B4: the words for a shop name locked by the passport approval. The same text as the server's
 * and ui/passportModel's (a test keeps them equal); repeated here so this module stays free of
 * runtime imports.
 */
export const nameLockedMessage = (name: string) =>
  `Your shop name is locked to your verified business name: ${name}. Contact support to change it.`;

/** A name_locked refusal: the server's words, else rebuilt from its lockedName; null otherwise. */
function nameLockedText(error: unknown): string | null {
  const e = error as { code?: unknown; message?: unknown; lockedName?: unknown; details?: { lockedName?: unknown } } | null;
  if (e?.code !== "name_locked") return null;
  if (typeof e.message === "string" && e.message.startsWith("Your shop name is locked")) return e.message;
  const name = e.lockedName ?? e.details?.lockedName;
  return typeof name === "string" && name ? nameLockedMessage(name) : "Your shop name is locked to your verified business name. Contact support to change it.";
}

/** A server refusal (an ApiError's code) in the merchant's words. */
export function refusalText(error: unknown): string {
  const locked = nameLockedText(error);
  if (locked) return locked;
  const code = (error as { code?: unknown } | null)?.code;
  return (typeof code === "string" && REFUSALS[code]) || "Something went wrong. Try again.";
}

export interface LoadView {
  readonly message: string;
  readonly membership: boolean;
}

/** Why the deed could not load, and whether the Membership panel is the way forward. */
export function loadErrorView(error: unknown): LoadView {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "unauthorized") return Object.freeze({ message: "Sign in to build a shop.", membership: false });
  if (code === "demo_disabled") return Object.freeze({ message: REFUSALS.demo_disabled, membership: false });
  return Object.freeze({ message: "Your deed could not load. Try again.", membership: false });
}

/** No merchant record yet, or no build level: the wizard sends the player to Membership. */
export const needsMembership = (deed: Deed) => !deed.member || deed.merchant === null;

interface MapPlot {
  readonly id: string;
  readonly door: { readonly x: number; readonly z: number };
}

export type PlotMark = "free" | "mine" | "taken";

export interface MapPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly mark: PlotMark;
}

const MAP = Object.freeze({ size: 100, pad: 10 });

/**
 * The street plots on a small top-down map (SVG units 0..100): free plots
 * from /plots/available, the member's own, the rest taken. Plots missing from
 * this layout are not drawn (the list below the map still offers them).
 */
export function plotMap(layoutPlots: readonly MapPlot[], free: readonly StreetPlot[], mine: string | null): readonly MapPoint[] {
  if (layoutPlots.length === 0) return Object.freeze([]);
  const xs = layoutPlots.map((p) => p.door.x);
  const zs = layoutPlots.map((p) => p.door.z);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), 1);
  const scale = (MAP.size - 2 * MAP.pad) / span;
  const freeIds = new Set(free.map((p) => p.plotId));
  return Object.freeze(layoutPlots.map((p) => Object.freeze({
    id: p.id,
    x: MAP.pad + (p.door.x - Math.min(...xs)) * scale,
    y: MAP.pad + (p.door.z - Math.min(...zs)) * scale,
    mark: p.id === mine ? "mine" : freeIds.has(p.id) ? "free" : "taken",
  })));
}

/** B4: once verified, the name step shows why it cannot change (from the deed, before any save). */
export function nameLockNotice(deed: Deed): string | null {
  return deed.nameLocked && deed.merchant ? nameLockedMessage(deed.merchant.name) : null;
}
