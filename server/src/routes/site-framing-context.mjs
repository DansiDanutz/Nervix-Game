/** Per-context site framing check: one cache and one request budget per client, built on first use. */
import { createClientLimiter } from "../client-limiter.mjs";
import { defaultWebsiteDeps } from "../passport-fetch.mjs";
import { createSiteFraming } from "../site-framing.mjs";

const RATE = Object.freeze({ burst: 20, perSecond: 0.5 });
const built = new WeakMap();

export function siteFramingOf(ctx) {
  if (!built.has(ctx)) {
    // Test runs never reach the network: they inject ctx.passport.website or get "unknown".
    const deps = ctx.passport?.website ?? (ctx.testMode ? null : defaultWebsiteDeps());
    built.set(ctx, Object.freeze({
      check: createSiteFraming({ deps }),
      limit: createClientLimiter(RATE, Date.now, "too many site checks, retry shortly"),
    }));
  }
  return built.get(ctx);
}
