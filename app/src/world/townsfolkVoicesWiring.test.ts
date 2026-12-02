// Townsfolk voices (W2) wiring: source-level checks; the behaviour is covered by townsfolkLines.test.ts
// and e2e/townsfolk-voices.spec.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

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
