/**
 * Per-context membership state, built once per route context (memoized on the
 * ctx object): the validated plan config, the webhook dispatcher with its
 * secret, and the one-time sync of plan rows from the config.
 */

import { loadMembershipConfig, planById } from "../membership-config.mjs";
import { createPaymentsWebhook, webhookSecretFor } from "../payments-webhook.mjs";
import { createGoodsWebhook } from "./orders.mjs";

const configs = new WeakMap();
const webhooks = new WeakMap();
const syncs = new WeakMap();

const envOf = (ctx) => ctx.env ?? process.env;

/** The validated membership config (ctx.membershipConfig when the context carries one). */
export function membershipConfigOf(ctx) {
  if (ctx.membershipConfig) return ctx.membershipConfig;
  if (!configs.has(ctx)) configs.set(ctx, loadMembershipConfig(envOf(ctx)));
  return configs.get(ctx);
}

/** { handler, demoSecret }: the dispatcher, and the local secret the demo adapter may sign with (null otherwise). */
export function paymentsWebhookOf(ctx) {
  if (!webhooks.has(ctx)) {
    const { secret, demo } = webhookSecretFor(envOf(ctx), { publicDemo: Boolean(ctx.publicDemo) });
    const config = membershipConfigOf(ctx);
    const handler = createPaymentsWebhook({
      store: ctx.db.store,
      secret,
      planFor: (id) => planById(config, id),
      goods: createGoodsWebhook(ctx),
      now: ctx.clock?.now ?? Date.now,
    });
    webhooks.set(ctx, Object.freeze({ handler, demoSecret: demo ? secret : null }));
  }
  return webhooks.get(ctx);
}

/** Upserts the plan rows from the config once per context, before the first order or grant references them. */
export function plansSynced(ctx) {
  if (!syncs.has(ctx)) {
    const pending = ctx.db.store.syncMembershipPlans(membershipConfigOf(ctx).plans);
    syncs.set(ctx, pending.catch((error) => {
      syncs.delete(ctx);
      throw error;
    }));
  }
  return syncs.get(ctx);
}
