import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Source-level guards for the OpenPlayers seat flow (.tsx cannot run under node --test).
// Behaviour: app/e2e/openplayers-seat.spec.ts.
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");

test("the launcher opens a named window with the handle kept: never noopener or noreferrer", () => {
  const hook = read("world/useTableSession.ts");
  assert.match(hook, /launchOpenPlayers\(/);
  assert.match(hook, /window\.open\(/);
  assert.doesNotMatch(hook + read("world/openPlayersLauncher.ts").replace(/\/\*\*[\s\S]*?\*\//g, ""), /noopener|noreferrer/);
});

test("the OpenPlayers URL comes from VITE_OPENPLAYERS_URL through the validator", () => {
  const src = read("world/openPlayersUrl.ts");
  assert.match(src, /import\.meta\.env\.VITE_OPENPLAYERS_URL/);
  assert.match(src, /import\.meta\.env\.DEV/);
  assert.match(read("vite-env.d.ts"), /VITE_OPENPLAYERS_URL\?: string/);
});

test("the game never handles OpenPlayers credentials", () => {
  for (const rel of ["world/useTableSession.ts", "world/openPlayersUrl.ts", "ui/TableOverlay.tsx"]) {
    assert.doesNotMatch(read(rel), /password|token|cookie|localStorage|postMessage/i, rel);
  }
});

test("App routes a seat target to the table session and passes occupancy to targetAt", () => {
  const app = read("App.tsx");
  assert.match(app, /useTableSession\(/);
  assert.match(app, /occupiedSeats\(SEAT_SPEC, players\)/);
  assert.match(app, /targetAt\(place, layout, x, z, directory, occupied\)/);
  assert.match(app, /t\.kind === "seat"/);
  assert.match(app, /<TableOverlay /);
  assert.match(app, /setTeleport\(/);
});

test("the return lands on the plaza street without a business check", () => {
  const app = read("App.tsx");
  assert.match(app, /moveTo\(PLAZA, exit\)/);
});

test("while seated the world is locked: SceneView, PlayerController and LocalAvatar get it", () => {
  const scene = read("scene/SceneView.tsx");
  assert.match(scene, /frameloop=\{props\.paused \? "demand" : "always"\}/);
  assert.match(scene, /locked=\{props\.locked\}/);
  const pc = read("player/PlayerController.tsx");
  assert.match(pc, /holdsMovement\(waitForWorld, arrivalDrawn\.get\(\)\) \|\| locked/);
  assert.match(pc, /if \(lockedRef\.current\) return;/);
  assert.match(pc, /held, locked/);
  assert.match(pc, /<LocalAvatar [^>]*seated=\{seated\}/);
  assert.match(read("player/LocalAvatar.tsx"), /SEAT_DROP/);
});

test("the table overlay has its states, buttons and test ids", () => {
  const src = read("ui/TableOverlay.tsx");
  for (const id of ["table-overlay", "open-openplayers", "leave-table", "table-fade"]) {
    assert.match(src, new RegExp(`data-testid="${id}"`), id);
  }
  assert.match(src, /data-table-state=/);
  assert.match(src, /role="dialog"/);
  assert.match(src, /Opening OpenPlayers…/);
  assert.match(src, /Playing at OpenPlayers — close the app to return/);
  assert.match(src, /import "\.\/TableOverlay\.css"/);
});

test("the shell keys know when the player is seated", () => {
  const keys = read("input/useShellKeys.ts");
  assert.match(keys, /seated: boolean/);
  assert.match(keys, /action === "leave-table"/);
});
