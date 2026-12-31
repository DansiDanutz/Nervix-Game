// Run from app/: node --test src/world/guideFinder.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  GUIDE_FINDER_STORAGE_KEY, GUIDE_MAP_HINT, GUIDE_POINTER_LINE, GUIDE_POINTER_TOUCH_LINE, GUIDE_POINTER_MS, NO_GUIDE_MEMORY,
  createValueStore, guideSpot, pointerDue, pointerShowing, pointerSpoken, pointerStays, readGuideMemory, remember, writeGuideMemory,
  type PointerInput,
} from "./guideFinder.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** Exploring the square with the guide in the scene, never met and never pointed at, and nothing else on screen. */
const READY: PointerInput = Object.freeze({ exploring: true, atPlaza: true, guideInScene: true, memory: NO_GUIDE_MEMORY, busy: false, panelOpen: false });

test("the pointer is due once the player explores the square with the guide in the scene", () => {
  assert.equal(pointerDue(READY), true);
});

test("nothing is due on arrival: the first untouched frame has no pointer", () => {
  assert.equal(pointerDue({ ...READY, exploring: false }), false);
});

test("nothing points at a guide who is not in the scene, or from inside a building", () => {
  assert.equal(pointerDue({ ...READY, guideInScene: false }), false, "no figure off the GPU tier");
  assert.equal(pointerDue({ ...READY, atPlaza: false }), false);
});

test("the pointer waits while a seal prompt, a plaque card or a panel is up", () => {
  assert.equal(pointerDue({ ...READY, busy: true }), false);
  assert.equal(pointerDue({ ...READY, panelOpen: true }), false);
});

test("it is shown once: never again after it was shown, and never once the guide has been met", () => {
  assert.equal(pointerDue({ ...READY, memory: { met: false, pointed: true } }), false);
  assert.equal(pointerDue({ ...READY, memory: { met: true, pointed: false } }), false);
  assert.equal(pointerDue({ ...READY, memory: { met: true, pointed: true } }), false);
});

test("a line on screen is put away when something else comes up, the player leaves or meets the guide", () => {
  const showing = { atPlaza: true, busy: false, met: false };
  assert.equal(pointerStays(showing), true);
  assert.equal(pointerStays({ ...showing, busy: true }), false);
  assert.equal(pointerStays({ ...showing, atPlaza: false }), false);
  assert.equal(pointerStays({ ...showing, met: true }), false);
});

test("what this browser remembers is read back only when it is exactly what was written", () => {
  assert.deepEqual(NO_GUIDE_MEMORY, { met: false, pointed: false });
  assert.ok(Object.isFrozen(NO_GUIDE_MEMORY));
  for (const memory of [{ met: false, pointed: true }, { met: true, pointed: false }, { met: true, pointed: true }]) {
    assert.deepEqual(readGuideMemory(writeGuideMemory(memory)), memory);
  }
  assert.equal(writeGuideMemory({ met: true, pointed: true }), '{"met":true,"pointed":true}');
});

test("anything else in storage is nothing remembered", () => {
  const bad = [
    null, undefined, "", "true", "null", "[]", "{", '{"met":"yes","pointed":true}', '{"met":true}', '{"met":1,"pointed":0}',
    '{"met":true,"pointed":true,"extra":1}', "x".repeat(5000), 7, {},
  ];
  for (const raw of bad) assert.equal(readGuideMemory(raw), NO_GUIDE_MEMORY, String(raw).slice(0, 40));
});

test("remembering returns a new frozen record, or the same one when nothing changed", () => {
  const pointed = remember(NO_GUIDE_MEMORY, { pointed: true });
  assert.deepEqual(pointed, { met: false, pointed: true });
  assert.ok(Object.isFrozen(pointed));
  assert.deepEqual(NO_GUIDE_MEMORY, { met: false, pointed: false }, "the record given is not changed");
  assert.equal(remember(pointed, { pointed: true }), pointed);
  assert.deepEqual(remember(pointed, { met: true }), { met: true, pointed: true });
});

test("the key is namespaced and versioned like the client's other keys", () => {
  assert.equal(GUIDE_FINDER_STORAGE_KEY, "nervix.guideFinder.v1");
  assert.match(source("./noticeBoard.ts"), /NOTICE_STORAGE_KEY = "nervix\.notices\.v1"/);
});

test("a finger is sent to the Menu for the map, not to a key", () => {
  assert.equal(GUIDE_POINTER_TOUCH_LINE, "A town guide is waiting on the arrival street, behind where you came in. The map is in the Menu.");
});

test("the line says where the guide is and names the map's key, which is the key the shell listens for", () => {
  assert.equal(GUIDE_POINTER_LINE, "A town guide is waiting on the arrival street, behind where you came in. Press `M` for the map.");
  assert.equal(pointerSpoken(), "A town guide is waiting on the arrival street, behind where you came in. Press M for the map.");
  const keys = [...GUIDE_POINTER_LINE.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  assert.deepEqual(keys, ["M"]);
  // Pinned to input/keys.ts: rebinding the map fails here until the line is rewritten.
  assert.match(source("../input/keys.ts"), /if \(key === "m"\) return input\.repeat \|\| !input\.atPlaza \? NONE : only\("toggle-map"\);/);
  assert.match(source("../input/useShellKeys.ts"), /action === "toggle-map"\) townMapOpen\.toggle\(\)/);
  assert.ok(GUIDE_POINTER_MS >= 8000 && GUIDE_POINTER_MS <= 20000, "long enough to read two sentences, short enough not to linger");
});

test("the guide really stands on the arrival street behind the arrival camera, as the line and the map hint say", () => {
  const walkers = source("../scene/plazaWalkers.ts");
  const spot = /id: "town_guide",[^\n]*path: Object\.freeze\(\[\[(-?[\d.]+), (-?[\d.]+)\] as const\]\)/.exec(walkers);
  assert.ok(spot, "the guide's spot is in plazaWalkers.ts");
  const manifest = JSON.parse(source("../../public/slice/manifest.json")) as { runtime_layout: { plaza: { spawn: { x: number; z: number } } } };
  const { spawn } = manifest.runtime_layout.plaza;
  // The player arrives looking west (toward -x) along the street: east of the spawn is behind them.
  assert.ok(Number(spot[1]) > spawn.x, "east of the spawn: behind where the player came in");
  assert.ok(Math.abs(Number(spot[2]) - spawn.z) < 4, "on the street the player arrives on");
  assert.equal(GUIDE_MAP_HINT, "Walk up for a tip on what to do.");
  assert.match(source("./townGuide.ts"), /export const GUIDE_ENTER_M = 3\.2;/);
});

test("a value store tells its listeners of a change, and only of a change", () => {
  const store = createValueStore<number | null>(null);
  let calls = 0;
  const off = store.subscribe(() => { calls += 1; });
  store.set(null);
  assert.equal(calls, 0);
  store.set(4);
  store.set(4);
  assert.equal(calls, 1);
  assert.equal(store.get(), 4);
  off();
  store.set(5);
  assert.equal(calls, 1);
});

test("the running client starts with no guide in the scene and no pointer showing", () => {
  assert.equal(guideSpot.get(), null);
  assert.equal(pointerShowing.get(), false);
});

test("the model has no runtime imports", () => {
  const imports = source("./guideFinder.ts").split("\n").filter((line) => /^import\b/.test(line));
  assert.ok(imports.every((line) => /^import type /.test(line)), imports.join("\n"));
});
