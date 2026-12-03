/** Opt-in pilot plots. Guest previews must never grant BUILD or merchant authority. */
import { readFileSync } from "node:fs";

const PLOT_IDS = new Set(JSON.parse(readFileSync(new URL("../../shared/contracts/house-plots.json", import.meta.url))).plots.map((p) => p.id));
export const GUEST_HOUSE_PLOTS_ENV = "NERVIX_WORLD_GUEST_HOUSE_PLOTS";
export const NO_GUEST_PLOTS = Object.freeze([]);
const MAX_GUEST_PLOTS = 5;

export function loadGuestHousePlots(env, { publicDemo = false } = {}) {
  const raw = env[GUEST_HOUSE_PLOTS_ENV]?.trim();
  if (publicDemo || !raw) return NO_GUEST_PLOTS;
  const plots = raw.split(",").map((id) => id.trim());
  if (plots.length > MAX_GUEST_PLOTS || new Set(plots).size !== plots.length || plots.some((id) => !PLOT_IDS.has(id))) {
    throw new Error(`${GUEST_HOUSE_PLOTS_ENV} must name up to five distinct contract street plots`);
  }
  if (!env.DATABASE_URL || (env.NODE_ENV !== "test" && !env.RESEND_API_KEY?.trim())) {
    throw new Error("guest house previews require a database and real email verification outside tests");
  }
  return Object.freeze(plots);
}

export const guestPlotsFor = (ctx, { user, level }) =>
  !ctx.publicDemo && level === "browse" && user?.emailVerified === true && user?.profileCompleted === true
    ? ctx.guestHousePlots ?? NO_GUEST_PLOTS
    : NO_GUEST_PLOTS;
