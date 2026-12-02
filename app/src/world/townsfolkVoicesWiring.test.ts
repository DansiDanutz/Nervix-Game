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
