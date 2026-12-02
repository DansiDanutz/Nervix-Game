// Run from app/: node --test src/ui/emoteBarModel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { EMOTE_COOLDOWN_HINT, EMOTE_UNSEEN_HINT, emoteBarView, nextOpen } from "./emoteBarModel.ts";

test("in a room with the cooldown ready, the buttons work and say who the others will see", () => {
  assert.deepEqual(emoteBarView({ shownAs: "Mira", ready: true }), { enabled: true, hint: "Everyone here sees it over “Mira”." });
});

test("a player who hides their name is told the name the others see, never their own", () => {
  const view = emoteBarView({ shownAs: "Anonymous", ready: true });
  assert.equal(view.enabled, true, "the server still shows their avatar, so the emote is seen");
  assert.equal(view.hint, "Everyone here sees it over “Anonymous”.");
});

test("when nobody can see the player the buttons are off, with the reason", () => {
  const view = emoteBarView({ shownAs: null, ready: true });
  assert.deepEqual(view, { enabled: false, hint: EMOTE_UNSEEN_HINT });
  assert.match(view.hint, /nobody can see you/i);
  assert.deepEqual(emoteBarView({ shownAs: null, ready: false }), view, "unseen outranks the cooldown");
});

test("during the cooldown the buttons are off: the bar never offers what the server would drop", () => {
  const view = emoteBarView({ shownAs: "Mira", ready: false });
  assert.deepEqual(view, { enabled: false, hint: EMOTE_COOLDOWN_HINT });
  assert.doesNotMatch(view.hint, /Mira/);
});

test("the view is frozen", () => {
  assert.ok(Object.isFrozen(emoteBarView({ shownAs: "Mira", ready: true })));
});

test("the row opens and closes on the toggle, and closes after a pick or Esc", () => {
  assert.equal(nextOpen(false, "toggle"), true);
  assert.equal(nextOpen(true, "toggle"), false);
  assert.equal(nextOpen(true, "pick"), false);
  assert.equal(nextOpen(true, "escape"), false);
  assert.equal(nextOpen(false, "pick"), false);
  assert.equal(nextOpen(false, "escape"), false);
});
