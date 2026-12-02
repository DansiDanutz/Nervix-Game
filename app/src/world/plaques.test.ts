// Run from app/: node --test src/world/plaques.test.ts (Node type stripping, no deps)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LANDMARKS } from "./landmarks.ts";
import {
  PLAQUE_KEY, PLAQUE_LORE, PLAQUE_LORE_WORDS, nextOpenPlaque, plaqueOf, plaqueOffer, plaquePromptLabel, plaquePromptVerb, togglePlaque, type PlaqueInput,
} from "./plaques.ts";

const words = (text: string) => text.trim().split(/\s+/).length;
const at = (over: Partial<PlaqueInput> = {}): PlaqueInput => ({ exploring: true, placeKind: "plaza", seated: false, nearbyId: "fountain", sealWaiting: false, photoMode: false, ...over });

test("every landmark has a plaque, and no plaque is written for a place that does not exist", () => {
  assert.deepEqual(Object.keys(PLAQUE_LORE).sort(), LANDMARKS.map((l) => l.id).sort());
  assert.ok(Object.isFrozen(PLAQUE_LORE));
});

test("each plaque's lore is one paragraph of 40 to 70 words, new to the game", () => {
  assert.deepEqual(PLAQUE_LORE_WORDS, { min: 40, max: 70 });
  const seen = new Set<string>();
  for (const l of LANDMARKS) {
    const lore = PLAQUE_LORE[l.id];
    const count = words(lore);
    assert.ok(count >= PLAQUE_LORE_WORDS.min && count <= PLAQUE_LORE_WORDS.max, `${l.id}: ${count} words`);
    assert.doesNotMatch(lore, /\n/, `${l.id}: one paragraph`);
    assert.match(lore, /^[A-Z].*[.!?'’]$/, `${l.id}: whole sentences`);
    assert.notEqual(lore, l.story);
    assert.notEqual(lore, l.epilogue);
    assert.ok(!seen.has(lore), `${l.id}: its own lore`);
    seen.add(lore);
  }
});

test("the lore names no fixture merchant and no platform product: merchant data loads at run time", () => {
  for (const [id, lore] of Object.entries(PLAQUE_LORE)) {
    assert.doesNotMatch(lore, /OpenPlayers|OpenPoker|Test Builder|Nervix/i, id);
    // The seals' stories belong to the quest and its epilogues: a plaque gives nothing away early.
    assert.doesNotMatch(lore, /\bseals?\b/i, id);
  }
  assert.doesNotMatch(readFileSync(new URL("./plaques.ts", import.meta.url), "utf8"), /OpenPlayers|Test Builder/);
});

test("a plaque is the landmark's name, its story and then its lore", () => {
  const cafe = LANDMARKS.find((l) => l.id === "cafe")!;
  const plaque = plaqueOf(LANDMARKS, "cafe");
  assert.deepEqual(plaque, { id: "cafe", name: "The Café", paragraphs: [cafe.story, PLAQUE_LORE.cafe] });
  assert.ok(Object.isFrozen(plaque) && Object.isFrozen(plaque?.paragraphs));
  assert.equal(plaqueOf(LANDMARKS, "nowhere"), null);
  assert.equal(plaqueOf(LANDMARKS, null), null);
  assert.equal(plaqueOf([{ ...cafe, id: "unwritten" }], "unwritten"), null, "a landmark with no lore has no plaque");
});

test("the plaque of the landmark in reach is on offer once the player explores the plaza", () => {
  assert.equal(plaqueOffer(LANDMARKS, at())?.id, "fountain");
  assert.equal(plaqueOffer(LANDMARKS, at({ nearbyId: "street-arch" }))?.name, "The West Arch");
  assert.equal(plaqueOffer(LANDMARKS, at({ nearbyId: null })), null, "nothing in reach");
  assert.equal(plaqueOffer(LANDMARKS, at({ nearbyId: "a-lamp-post" })), null, "not a landmark");
});

test("nothing is offered on the first untouched frame: the spawn and the fountain are landmarks", () => {
  assert.equal(plaqueOffer(LANDMARKS, at({ exploring: false, nearbyId: "compass-rose" })), null);
  assert.equal(plaqueOffer(LANDMARKS, at({ exploring: false })), null);
});

test("no plaque inside a house or the salon, at a poker table, or while a seal waits to be recovered there", () => {
  assert.equal(plaqueOffer(LANDMARKS, at({ placeKind: "house" })), null);
  assert.equal(plaqueOffer(LANDMARKS, at({ placeKind: "venue" })), null);
  assert.equal(plaqueOffer(LANDMARKS, at({ seated: true })), null);
  assert.equal(plaqueOffer(LANDMARKS, at({ nearbyId: "cafe", sealWaiting: true })), null, "the prompt is the seal's button");
  assert.equal(plaqueOffer(LANDMARKS, at({ nearbyId: "cafe" }))?.id, "cafe");
});

test("an open plaque stays open only while it is the one on offer: walking away closes it", () => {
  const fountain = plaqueOf(LANDMARKS, "fountain");
  const cafe = plaqueOf(LANDMARKS, "cafe");
  assert.equal(nextOpenPlaque("fountain", fountain), "fountain");
  assert.equal(nextOpenPlaque("fountain", null), null, "out of reach");
  assert.equal(nextOpenPlaque("fountain", cafe), null, "another landmark took the prompt: its plaque is not opened unasked");
  assert.equal(nextOpenPlaque(null, fountain), null, "an offer alone opens nothing");
});

test("the key and the button toggle the plaque on offer, and do nothing with none", () => {
  const fountain = plaqueOf(LANDMARKS, "fountain");
  const cafe = plaqueOf(LANDMARKS, "cafe");
  assert.equal(togglePlaque(null, fountain), "fountain");
  assert.equal(togglePlaque("fountain", fountain), null);
  assert.equal(togglePlaque("fountain", cafe), "cafe", "a stale open plaque gives way to the one in reach");
  assert.equal(togglePlaque(null, null), null);
  assert.equal(togglePlaque("fountain", null), null);
});

test("the prompt names its key and says what it will do", () => {
  assert.equal(PLAQUE_KEY, "F");
  assert.equal(plaquePromptLabel(false), "Read the plaque");
  assert.equal(plaquePromptLabel(true), "Close the plaque");
  // A narrow screen shows the first word only; the button's name still begins with what is shown.
  for (const open of [false, true]) assert.ok(plaquePromptLabel(open).startsWith(`${plaquePromptVerb(open)} `));
  assert.deepEqual([plaquePromptVerb(false), plaquePromptVerb(true)], ["Read", "Close"]);
});

test("the model stays node-testable: it imports types only", () => {
  const imports = readFileSync(new URL("./plaques.ts", import.meta.url), "utf8").split("\n").filter((line) => /^import\b/.test(line));
  assert.ok(imports.every((line) => /^import type /.test(line)), imports.join("\n"));
});

test("photo mode hides the HUD, so no plaque is offered and an open one closes: it cannot take Esc unseen", () => {
  const before = plaqueOffer(LANDMARKS, at());
  assert.ok(before);
  const during = plaqueOffer(LANDMARKS, at({ photoMode: true }));
  assert.equal(during, null);
  assert.equal(nextOpenPlaque(before.id, during), null, "the card being read closes when photo mode starts");
  assert.equal(togglePlaque(null, during), null, "F opens nothing in photo mode");
});
