import { defineConfig } from "@playwright/test";
import { e2ePorts } from "./e2e/ports";
import { passportZonePath } from "./e2e/helpers/passportZone";

// E2E_API_PORT, E2E_WEB_PORT and E2E_DB give a run its own ports and database (e2e/ports.ts);
// prepare-db.mjs reads the same variables, so the server always uses the database it prepared.
const { apiPort: API_PORT, webPort: WEB_PORT, db: DB } = e2ePorts(process.env);

/**
 * Slice E2E: real server (NODE_ENV=test, fixture subscribers) against a fresh
 * throwaway Postgres database, plus the Vite dev app. Never touches the dev DB.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    viewport: { width: 1280, height: 720 },
    launchOptions: {
      // Reuse an already-cached browser when the pinned revision is not installed.
      executablePath: process.env.PW_CHROMIUM_PATH || undefined,
      // PW_GL=metal renders on the GPU (real frame rate); the default is portable SwiftShader.
      args: process.env.PW_GL === "metal"
        ? ["--use-gl=angle", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
        : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
  webServer: [
    {
      command: `node ../server/src/index.mjs`,
      url: `http://127.0.0.1:${API_PORT}/health`,
      reuseExistingServer: false,
      env: {
        NODE_ENV: "test",
        PORT: String(API_PORT),
        DATABASE_URL: `postgres:///${DB}?host=%2Ftmp`,
        NERVIX_WORLD_TEST_SUBSCRIBER: "usr_openplayers,usr_test,usr_sub,usr_unverified",
        NERVIXPAY_AGENT_TOKEN: "",
        RESEND_API_KEY: "",
        // Business Passport website checks read this test-only zone file and never reach the network.
        NERVIX_PASSPORT_TEST_ZONE: passportZonePath(API_PORT),
        // The shortest owner-check interval the config allows, so a later check in one test can refill its budget.
        NERVIX_PASSPORT_CHECK_INTERVAL_SECONDS: "10",
        // Every test player connects from this machine: the 100 crowd bots need more than the
        // per-address limit (32), which server/src tests cover on its own.
        PRESENCE_MAX_PER_ADDRESS: "150",
      },
    },
    {
      command: `pnpm exec vite --port ${WEB_PORT} --strictPort --host 127.0.0.1`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      // Presence must use the throwaway test server, never another running instance.
      env: { VITE_API_TARGET: `http://127.0.0.1:${API_PORT}`, VITE_WS_URL: `ws://127.0.0.1:${API_PORT}/presence`,
        // The poker seat opens a stub app (openplayers-seat.spec.ts routes it); E2E never reaches dangg.live.
        VITE_TABLE_APP_URL: "https://openplayers.e2e.test/play" },
    },
  ],
});
