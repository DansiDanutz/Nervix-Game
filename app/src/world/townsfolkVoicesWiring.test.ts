// Townsfolk voices (W2) wiring: source-level checks; the behaviour is covered by townsfolkLines.test.ts
// and e2e/townsfolk-voices.spec.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("Pedestrians steps the model, draws the caption as the shared speech bubble and announces it at one place", () => {
  const scene = source("../scene/Pedestrians.tsx");
  assert.match(scene, /stepTownsfolk\(/);
  assert.match(scene, /<SpeechBubble\b/);
  assert.match(scene, /data-testid="townsfolk-bubble"/);
  assert.match(scene, /data-walker=\{/);
  assert.equal(scene.match(/announcer\.announce\(/g)?.length, 1, "one announce call site");
  assert.match(scene, /announcer\.announce\(spoken\)/, "it announces what spokenAnnouncement returned");
  assert.match(scene, /getObjectByName\(PLAYER_NODE\)/, "the player is read from this canvas, never a stale store");
});

test("player chat and townsfolk captions share one bubble", () => {
  const bubble = source("../world3d/SpeechBubble.tsx");
  assert.match(bubble, /export function SpeechBubble\(/);
  assert.match(bubble, /className="chat-bubble"/);
  assert.match(bubble, /import "\.\/ChatBubbles\.css"/);
  const chat = source("../world3d/ChatBubbles.tsx");
  assert.match(chat, /<SpeechBubble name=\{anchor\.name\} text=\{anchor\.text\} data-testid=\{`chat-bubble-\$\{anchor\.key\}`\} data-self=\{anchor\.self\} \/>/);
  assert.doesNotMatch(chat, /className="chat-bubble"/, "the look lives in SpeechBubble only");
});

test("a bubble is as wide as its words up to a cap, never a column of single letters", () => {
  // WorldLabel positions the bubble absolutely inside a wrapper with no width, so without an
  // intrinsic width it shrinks to its narrowest wrap, which `overflow-wrap: anywhere` makes one letter.
  const rule = source("../world3d/ChatBubbles.css").match(/\.chat-bubble \{[^}]*\}/)?.[0] ?? "";
  assert.match(rule, /\bwidth: max-content;/);
  assert.match(rule, /\bmax-width: \d+px;/);
});

test("townsfolk voices are captions only: no audio anywhere in the model, the bubble or the scene component", () => {
  for (const path of ["./townsfolkLines.ts", "../world3d/SpeechBubble.tsx", "../scene/Pedestrians.tsx"]) {
    assert.doesNotMatch(source(path), /new Audio\(|AudioContext|<audio\b|\.mp3|\.ogg|\.wav/, path);
  }
});

test("the shared bubble stops growing at close range, through WorldLabel's nearDistance", () => {
  const bubble = source("../world3d/SpeechBubble.tsx");
  assert.match(bubble, /export const BUBBLE_NEAR_DISTANCE = \d+(\.\d+)?;/);
  assert.match(bubble, /nearDistance=\{BUBBLE_NEAR_DISTANCE\}/);
  const label = source("../scene/WorldLabel.tsx");
  assert.match(label, /labelPlacement\(world, camera, size, \{ distanceFactor, nearDistance, zIndexRange \}\)/);
});
