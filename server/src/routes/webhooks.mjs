/**
 * POST /webhooks/nervixpay: the single payment webhook (payments-webhook.mjs).
 *
 * A raw-body route (the signature is verified over the bytes), so the only
 * one allowed to skip the cookie Origin check (hmacVerified, M5). It answers
 * with the dispatcher's own status: 401 for a bad signature, 422 for an
 * unknown link or a mismatch, 503 when unconfigured or on a transient error,
 * 200 otherwise (M3 fixes the pre-M3 gap where every outcome was a 200).
 */

import { rawBodyRoute } from "./write-guard.mjs";
import { paymentsWebhookOf } from "./membership-context.mjs";

export function createWebhookRoutes(ctx) {
  return {
    "POST /webhooks/nervixpay": rawBodyRoute(
      async (body) => paymentsWebhookOf(ctx).handler.handle(body.raw, body.headers),
      { hmacVerified: true },
    ),
  };
}
