import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ACCESS_TIERS, HERO_CAST, SHOWCASE_SCENES, SQUARE_ACTIVITIES, WORLD_HIGHLIGHTS } from "./accessGateContent.ts";

const PUBLIC_DIR = new URL("../../public/", import.meta.url);
const BODIES = JSON.parse(readFileSync(new URL("../../../shared/contracts/avatar-bodies.json", import.meta.url), "utf8")) as {
  bodies: { id: string; kit: string }[];
};

test("every landing showcase scene and hero portrait exists in app/public/showcase/", () => {
  for (const s of SHOWCASE_SCENES) {
    assert.ok(s.image.startsWith("/showcase/"), s.id);
    assert.ok(existsSync(new URL(s.image.slice(1), PUBLIC_DIR)), `missing ${s.image}`);
    assert.ok(s.alt.length > 20, `${s.id} has descriptive alt text`);
    assert.ok(Object.isFrozen(s));
  }
  for (const h of HERO_CAST) {
    assert.ok(h.image.startsWith("/showcase/"), h.id);
    assert.ok(existsSync(new URL(h.image.slice(1), PUBLIC_DIR)), `missing ${h.image}`);
    assert.ok(h.alt.length > 20, `${h.id} has descriptive alt text`);
    assert.ok(Object.isFrozen(h));
  }
});

test("HERO_CAST showcases every sculpted AV2 hero in shared/contracts/avatar-bodies.json", () => {
  const av2Ids = BODIES.bodies.filter((b) => b.kit === "av2").map((b) => b.id).sort();
  const castIds = HERO_CAST.map((h) => h.id).sort();
  assert.deepEqual(castIds, av2Ids);
});

test("ACCESS_TIERS and WORLD_HIGHLIGHTS are frozen and complete", () => {
  assert.deepEqual(ACCESS_TIERS.map((t) => t.id), ["explore", "browse", "build"]);
  assert.ok(Object.isFrozen(ACCESS_TIERS));
  assert.ok(Object.isFrozen(WORLD_HIGHLIGHTS) && WORLD_HIGHLIGHTS.length === 3);
});

const SRC = new URL("../", import.meta.url);
const source = (rel: string) => readFileSync(new URL(rel, SRC), "utf8");
const wordCount = (text: string) => text.trim().split(/\s+/).length;

test("the landing page says what there is to do in the square: seven things, each one built", () => {
  assert.deepEqual(SQUARE_ACTIVITIES.map((a) => a.id), ["quest", "guide", "townsfolk", "compass", "journal", "postcards", "handbook"]);
  assert.ok(Object.isFrozen(SQUARE_ACTIVITIES) && SQUARE_ACTIVITIES.every((a) => Object.isFrozen(a)));
  // Each activity names the file that makes it real: a feature that is removed fails here, so the
  // landing page cannot go on promising it.
  for (const activity of SQUARE_ACTIVITIES) {
    assert.ok(existsSync(new URL(activity.builtIn, SRC)), `${activity.id}: ${activity.builtIn} exists`);
  }
});

test("each activity is a short title and two or three plain sentences", () => {
  for (const a of SQUARE_ACTIVITIES) {
    assert.ok(wordCount(a.title) >= 2 && wordCount(a.title) <= 7, `${a.id} title`);
    assert.ok(wordCount(a.body) >= 20 && wordCount(a.body) <= 45, `${a.id} body is ${wordCount(a.body)} words`);
    assert.doesNotMatch(`${a.title} ${a.body}`, /!/, `${a.id}: no exclamation marks`);
    assert.doesNotMatch(a.body, /\b(win|prize|reward|jackpot|bet|free money)\b/i, a.id);
  }
  assert.equal(new Set(SQUARE_ACTIVITIES.map((a) => a.title)).size, SQUARE_ACTIVITIES.length);
});

test("what the landing page says about the square is true of the code", () => {
  const body = (id: string) => SQUARE_ACTIVITIES.find((a) => a.id === id)!.body;
  // The quest: three seals, and the server says no purchase is needed.
  assert.match(body("quest"), /three/);
  assert.match(source("../../server/src/quests.mjs"), /seals: Object\.freeze\(\["seal-court", "seal-cafe", "seal-venue"\]\)/);
  assert.match(source("../../server/src/quests.mjs"), /never requires a purchase/);
  // The guide: G opens it, seven landmarks.
  assert.match(body("guide"), /Press G/);
  assert.match(source("input/keys.ts"), /key === "g"/);
  assert.match(body("guide"), /seven/);
  assert.equal((source("world/landmarks.ts").match(/^  landmark\(\{$/gm) ?? []).length, 7);
  // Postcards: P, and nothing is uploaded.
  assert.match(body("postcards"), /Press P/);
  assert.match(source("input/keys.ts"), /key === "p"/);
  assert.doesNotMatch(source("ui/postcardCapture.ts"), /fetch\(|XMLHttpRequest|sendBeacon/);
  // Townsfolk speak in captions only.
  assert.match(body("townsfolk"), /captions/);
  // The journal is kept on the server.
  assert.match(source("net/api/journal.ts"), /\/me\/journal/);
});

test("the landing page draws the activities from the content module, in their own section", () => {
  const gate = source("ui/AccessGate.tsx");
  assert.match(gate, /id="square"/);
  assert.match(gate, /SQUARE_ACTIVITIES\.map\(/);
});
