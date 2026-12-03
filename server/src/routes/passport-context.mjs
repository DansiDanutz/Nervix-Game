/**
 * Per-context Business Passport dependencies, built lazily once per route
 * context (memoized on the ctx object): the validated config, the NervixPay
 * account adapter, the website-check network dependencies and the per-merchant
 * check limiter.
 *
 * `ctx.passport` may override { config, accounts, website, now } (in-process
 * tests inject a fake resolver and transport, so no test touches real DNS, the
 * internet or NervixPay). The public demo never builds these: every passport
 * route is disabled there before its handler runs.
 */

import { pilotFor, pilotProof } from "../founding-merchants.mjs";
import { loadPassportConfig } from "../passport-config.mjs";
import { nervixpayAccountsFor } from "../passport-nervixpay.mjs";
import { defaultWebsiteDeps } from "../passport-fetch.mjs";
import { createClientLimiter } from "../client-limiter.mjs";

const built = new WeakMap();

export function passportDepsOf(ctx) {
  if (!built.has(ctx)) {
    const env = ctx.env ?? process.env;
    const overrides = ctx.passport ?? {};
    const config = overrides.config ?? loadPassportConfig(env);
    const now = overrides.now ?? ctx.clock?.now ?? Date.now;
    const rate = { burst: config.checkBurst, perSecond: 1 / config.checkIntervalSeconds };
    const accounts = overrides.accounts ?? nervixpayAccountsFor(env, config);
    const pilot = pilotFor(ctx);
    built.set(ctx, Object.freeze({
      store: ctx.db.store,
      config,
      now,
      accounts: Object.freeze({ ...accounts, lookup: async (id, ownerId) => pilotProof(pilot, ownerId, id) ?? accounts.lookup(id) }),
      website: overrides.website ?? defaultWebsiteDeps(config.limits),
      // Checks that reach the network (NervixPay lookup, website, re-check) are budgeted per merchant.
      limitNetwork: createClientLimiter(rate, now, "too many passport checks for this merchant, retry shortly"),
    }));
  }
  return built.get(ctx);
}
