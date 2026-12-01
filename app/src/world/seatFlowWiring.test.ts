import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level security guards for the OpenPlayers seat flow. Behaviour is unit-tested in
// openPlayersLauncher, tableSession, seatActivation and arrivalReady tests, and end to end
// in app/e2e/openplayers-seat.spec.ts.
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

test("the app window is opened with window.open, keeping the handle: never noopener or noreferrer", () => {
  const hook = read("world/useTableSession.ts");
  assert.match(hook, /attemptLaunch\(/);
  assert.match(hook, /window\.open\(/);
  const code = stripComments(hook + read("world/openPlayersLauncher.ts"));
  assert.doesNotMatch(code, /noopener|noreferrer/);
});

test("the OpenPlayers URL comes from VITE_OPENPLAYERS_URL through the validator", () => {
  const src = read("world/openPlayersUrl.ts");
  assert.match(src, /import\.meta\.env\.VITE_OPENPLAYERS_URL/);
  assert.match(src, /import\.meta\.env\.DEV/);
  assert.match(read("vite-env.d.ts"), /VITE_OPENPLAYERS_URL\?: string/);
});

test("the game never handles OpenPlayers credentials", () => {
  for (const rel of ["world/useTableSession.ts", "world/openPlayersLauncher.ts", "world/openPlayersUrl.ts", "ui/TableOverlay.tsx"]) {
    // The URL validator reads url.password only to refuse a URL that carries credentials.
    const code = stripComments(read(rel)).replace("url.username || url.password", "");
    assert.doesNotMatch(code, /password|token|cookie|localStorage|postMessage/i, rel);
  }
});
