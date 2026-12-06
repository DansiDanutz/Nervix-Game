/**
 * Nervix World demo API — node:http, in-memory state with optional Postgres.
 *
 * Demo only. No real identity provider, no real payments. Every state change
 * is server-side; the client never supplies authoritative amounts or payees.
 * Routes live in ./routes/*.mjs (registry: ./routes/index.mjs).
 *
 *   PORT=8787 node src/index.mjs
 *
 * Listens on loopback unless HOST says otherwise; a non-loopback HOST needs an
 * email provider (see startup-guard.mjs).
 */

import { createApiServer } from "./api-server.mjs";
import { retryOnDatabaseStarting } from "./boot-retry.mjs";
import { loadConnectionConfig } from "./connection-cap.mjs";
import { DEMO_MODE } from "./nervixpay.demo.mjs";
import { attachPresence } from "./presence.mjs";
import { presenceAdmissionDefaults } from "./presence-config.mjs";
import { createContext } from "./routes/context.mjs";
import { presenceSessionResolver } from "./routes/presence.mjs";
import { presenceStoreResolvers } from "./presence-resolvers.mjs";
import { createRoutes } from "./routes/index.mjs";
import { createRequestHandler } from "./routes/dispatch.mjs";
import { parseOrigins } from "./presence-origin.mjs";
import { assertPublicDemoEnv, PUBLIC_DEMO_HOST, PUBLIC_DEMO_PRESENCE } from "./public-demo.mjs";
import { assertSafeStartup, listenHost, trustedHosts } from "./startup-guard.mjs";
import { loadMembershipConfig } from "./membership-config.mjs";
import { loadPassportConfig } from "./passport-config.mjs";
import { loadDeedConfig } from "./deed-config.mjs";
import { loadMarketFeedConfig } from "./market-feed.mjs";

const DEFAULT_PORT = 8787;
const PORT = Number(process.env.PORT ?? DEFAULT_PORT);

// Boot guards: refuse to start on an unsafe environment (see public-demo.mjs and startup-guard.mjs).
let publicDemo = false;
let connections;
try {
  publicDemo = assertPublicDemoEnv(process.env);
  assertSafeStartup(process.env);
  // Membership prices and windows are config: an invalid override refuses to start.
  loadMembershipConfig(process.env);
  // So are the Business Passport defaults (verification strictness, re-check interval, approval mode).
  loadPassportConfig(process.env);
  // And the Deed flow's (plot hold length and hold budget).
  loadDeedConfig(process.env);
  // And the caps on open connections, which must leave room for every presence socket.
  connections = loadConnectionConfig(process.env);
  // And the Market Corner feed (on/off and the allowlisted source URLs).
  loadMarketFeedConfig(process.env);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
// The public demo is reached only through the local proxy (scripts/deploy/serve.mjs), never directly.
const HOST = publicDemo ? PUBLIC_DEMO_HOST : listenHost(process.env);

// A stray rejected promise is logged, never fatal: one bad request must not take the API down.
process.on("unhandledRejection", (reason) => console.error(`unhandled rejection: ${reason?.stack ?? reason}`));

const ctx = createContext();
const allowedOrigins = parseOrigins(process.env.PRESENCE_ALLOWED_ORIGINS);
const hosts = trustedHosts(process.env);
const server = createApiServer(createRequestHandler(createRoutes(ctx), { allowedOrigins, trustedHosts: hosts }), { ...connections });

// routes/me.mjs refreshes open presence sockets through db.presence after a privacy or avatar save.
ctx.db.presence = attachPresence(server, {
  trustedHosts: hosts,
  resolveSession: presenceSessionResolver(ctx),
  ...presenceStoreResolvers(ctx),
  ...(publicDemo ? PUBLIC_DEMO_PRESENCE : presenceAdmissionDefaults(process.env)),
});

async function boot() {
  const { db } = ctx;
  if (db.store) {
    db.campaigns = await retryOnDatabaseStarting(() => db.store.listCampaigns(), {
      onRetry: ({ attempt, maxAttempts, delayMs }) => {
        console.warn(`database starting up (57P03); retrying boot (${attempt}/${maxAttempts}) in ${delayMs}ms`);
      },
    });
    console.log(`loaded ${db.campaigns.length} campaigns from Postgres`);
  }
  server.listen(PORT, HOST, () => console.log(`nervix-world demo API on ${HOST}:${PORT} (demo=${DEMO_MODE}, publicDemo=${publicDemo})`));
  // GET /market: one refresh now, then every 4 h on an unref'd timer (market-feed.mjs).
  ctx.market.start();
}

boot().catch((error) => {
  console.error(`boot failed: ${error?.stack ?? error}`);
  process.exit(1);
});
