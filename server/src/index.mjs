/**
 * Nervix World demo API — node:http, in-memory state with optional Postgres.
 *
 * Demo only. No real identity provider, no real payments. Every state change
 * is server-side; the client never supplies authoritative amounts or payees.
 * Routes live in ./routes/*.mjs (registry: ./routes/index.mjs).
 *
 *   PORT=8787 node src/index.mjs
 */

import http from "node:http";
import { DEMO_MODE } from "./nervixpay.demo.mjs";
import { attachPresence } from "./presence.mjs";
import { createContext } from "./routes/context.mjs";
import { presenceSessionResolver } from "./routes/presence.mjs";
import { presenceStoreResolvers } from "./presence-resolvers.mjs";
import { createRoutes } from "./routes/index.mjs";
import { createRequestHandler } from "./routes/dispatch.mjs";
import { assertPublicDemoEnv, PUBLIC_DEMO_HOST, PUBLIC_DEMO_PRESENCE } from "./public-demo.mjs";

const DEFAULT_PORT = 8787;
const PORT = Number(process.env.PORT ?? DEFAULT_PORT);

// Public demo boot guard: refuse to start on an unsafe environment (see public-demo.mjs).
let publicDemo = false;
try {
  publicDemo = assertPublicDemoEnv(process.env);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
// The public demo is reached only through the local proxy (scripts/deploy/serve.mjs), never directly.
const HOST = publicDemo ? PUBLIC_DEMO_HOST : undefined;

// A stray rejected promise is logged, never fatal: one bad request must not take the API down.
process.on("unhandledRejection", (reason) => console.error(`unhandled rejection: ${reason?.stack ?? reason}`));

const ctx = createContext();
const server = http.createServer(createRequestHandler(createRoutes(ctx)));

attachPresence(server, {
  resolveSession: presenceSessionResolver(ctx),
  ...presenceStoreResolvers(ctx),
  ...(publicDemo ? PUBLIC_DEMO_PRESENCE : {}),
});

async function boot() {
  const { db } = ctx;
  if (db.store) {
    db.campaigns = await db.store.listCampaigns();
    console.log(`loaded ${db.campaigns.length} campaigns from Postgres`);
  }
  server.listen(PORT, HOST, () => console.log(`nervix-world demo API on ${HOST ?? ""}:${PORT} (demo=${DEMO_MODE}, publicDemo=${publicDemo})`));
}

boot();
