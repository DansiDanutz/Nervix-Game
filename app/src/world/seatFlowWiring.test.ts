import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level security guards for the table app seat flow. Behaviour is unit-tested in
// tableAppLauncher, tableSession, seatActivation and arrivalReady tests, and end to end
// in app/e2e/openplayers-seat.spec.ts.
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

test("the app window is opened with window.open, keeping the handle: never noopener or noreferrer", () => {
  const hook = read("world/useTableSession.ts");
  assert.match(hook, /attemptLaunch\(/);
  assert.match(hook, /window\.open\(/);
  const code = stripComments(hook + read("world/tableAppLauncher.ts"));
  assert.doesNotMatch(code, /noopener|noreferrer/);
});

test("the table app URL comes from VITE_TABLE_APP_URL through the validator", () => {
  const src = read("world/tableAppUrl.ts");
  assert.match(src, /import\.meta\.env\.VITE_TABLE_APP_URL/);
  assert.match(src, /import\.meta\.env\.DEV/);
  assert.match(read("vite-env.d.ts"), /VITE_TABLE_APP_URL\?: string/);
});

test("the game never handles table app credentials", () => {
  for (const rel of ["world/useTableSession.ts", "world/tableAppLauncher.ts", "world/tableAppUrl.ts", "ui/TableOverlay.tsx"]) {
    // The URL validator reads url.password only to refuse a URL that carries credentials.
    const code = stripComments(read(rel)).replace("url.username || url.password", "");
    assert.doesNotMatch(code, /password|token|cookie|localStorage|postMessage/i, rel);
  }
});

test("seat-flow copy carries no merchant name: the venue comes from VENUE_LABEL", () => {
  for (const rel of ["world/tableAnnounce.ts", "world/useTableSession.ts", "ui/TableOverlay.tsx"]) {
    assert.doesNotMatch(read(rel), /OpenPlayers/, rel);
  }
  assert.match(read("world/useTableSession.ts"), /tableAnnouncement\(state, VENUE_LABEL\)/);
  assert.match(read("ui/TableOverlay.tsx"), /\$\{VENUE_LABEL\}/);
});
