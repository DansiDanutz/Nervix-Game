import test from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_KEYS, consumesKey, isActivatableTarget, isTypingTarget, isZoomResetKey, keyName, pressKey, releaseKey, shellKeyActions, type ShellKeyInput,
} from "./keys.ts";

const el = (tagName: string, isContentEditable = false) => ({ tagName, isContentEditable });

test("text inputs, textareas, selects and editable content are typing targets", () => {
  assert.equal(isTypingTarget(el("INPUT")), true);
  assert.equal(isTypingTarget(el("TEXTAREA")), true);
  assert.equal(isTypingTarget(el("SELECT")), true);
  assert.equal(isTypingTarget(el("DIV", true)), true);
});

test("buttons, the canvas, the window and null are not typing targets", () => {
  assert.equal(isTypingTarget(el("BUTTON")), false);
  assert.equal(isTypingTarget(el("CANVAS")), false);
  assert.equal(isTypingTarget(null), false);
  assert.equal(isTypingTarget({}), false);
  assert.equal(isTypingTarget("INPUT"), false);
});

test("keyName lower-cases letters and keeps named keys", () => {
  assert.equal(keyName({ key: "W" }), "w");
  assert.equal(keyName({ key: "Escape" }), "escape");
  assert.equal(keyName({ key: "Enter" }), "enter");
});

/* CT1: held movement keys, activatable targets and shell key actions. */

const press = (key: string, extra: Record<string, unknown> = {}) => ({ key, target: el("CANVAS"), ...extra });

test("pressing adds the lower-cased key and returns a new set; releasing removes it", () => {
  const held = pressKey(EMPTY_KEYS, press("W"));
  assert.notEqual(held, EMPTY_KEYS);
  assert.equal(EMPTY_KEYS.size, 0);
  assert.equal(held.has("w"), true);
  const after = releaseKey(held, press("w"));
  assert.equal(after.has("w"), false);
  assert.equal(held.has("w"), true); // the old set is untouched
});

test("keys pressed while typing are never held", () => {
  assert.equal(pressKey(EMPTY_KEYS, { key: "w", target: el("INPUT") }).size, 0);
  assert.equal(pressKey(EMPTY_KEYS, { key: "w", target: el("SELECT") }).size, 0);
  assert.equal(pressKey(EMPTY_KEYS, { key: "w", target: el("DIV", true) }).size, 0);
});

test("a key pressed with a focused button still moves the player", () => {
  assert.equal(pressKey(EMPTY_KEYS, { key: "w", target: el("BUTTON") }).has("w"), true);
});

test("Meta down or up clears every held key (macOS drops keyup while Meta is held)", () => {
  const held = pressKey(pressKey(EMPTY_KEYS, press("w")), press("Shift"));
  assert.equal(pressKey(held, press("Meta")).size, 0);
  assert.equal(releaseKey(held, press("Meta")).size, 0);
  assert.equal(pressKey(held, press("w", { metaKey: true })).size, 0);
});

test("buttons, links, summaries and role=button elements are activatable; the canvas is not", () => {
  assert.equal(isActivatableTarget(el("BUTTON")), true);
  assert.equal(isActivatableTarget(el("A")), true);
  assert.equal(isActivatableTarget(el("SUMMARY")), true);
  assert.equal(isActivatableTarget({ tagName: "DIV", getAttribute: (n: string) => (n === "role" ? "button" : null) }), true);
  assert.equal(isActivatableTarget(el("INPUT")), true); // typing targets own Enter too
  assert.equal(isActivatableTarget(el("CANVAS")), false);
  assert.equal(isActivatableTarget(null), false);
});

const shell = (over: Partial<ShellKeyInput>): ShellKeyInput => ({
  key: "e", target: el("CANVAS"), panelsOpen: false, atPlaza: true, hasTarget: false, canCollectSeal: false, ...over,
});

test("E and Enter activate the door target from the canvas", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "e", hasTarget: true })), ["activate-target"]);
  assert.deepEqual(shellKeyActions(shell({ key: "Enter", hasTarget: true })), ["activate-target"]);
});

test("Enter on a focused button never activates a door; E still does", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "Enter", hasTarget: true, target: el("BUTTON") })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "e", hasTarget: true, target: el("BUTTON") })), ["activate-target"]);
});

test("auto-repeat and modified keys never activate a door", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "e", hasTarget: true, repeat: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "Enter", hasTarget: true, metaKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "e", hasTarget: true, ctrlKey: true })), []);
});

test("E collects a seal only when there is no door target", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "e", canCollectSeal: true })), ["collect-seal"]);
  assert.deepEqual(shellKeyActions(shell({ key: "Enter", canCollectSeal: true })), []);
});

test("Esc closes open side panels first and does not leave the place", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", panelsOpen: true, atPlaza: false })), ["close-panels"]);
});

test("Esc with no panels open closes the guide and leaves a venue or house", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", atPlaza: false })), ["close-guide", "leave-place"]);
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", atPlaza: true })), ["close-guide"]);
});

test("nothing fires while typing: Esc in a field does not leave the house", () => {
  for (const key of ["Escape", "Enter", "e", "g"]) {
    assert.deepEqual(shellKeyActions(shell({ key, atPlaza: false, hasTarget: true, target: el("TEXTAREA") })), []);
  }
});

test("G toggles the guide", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "G" })), ["toggle-guide"]);
});

test("a repeated Esc only ever closes panels: holding Esc never also leaves the place", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", repeat: true, atPlaza: false })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", repeat: true, atPlaza: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", repeat: true, panelsOpen: true, atPlaza: false })), ["close-panels"]);
});

test("Z resets the zoom, but never typed into a field, with a modifier or on auto-repeat", () => {
  const canvas = { tagName: "CANVAS" };
  assert.equal(isZoomResetKey({ key: "z", target: canvas }), true);
  assert.equal(isZoomResetKey({ key: "Z", target: canvas }), true);
  assert.equal(isZoomResetKey({ key: "z", target: { tagName: "INPUT" } }), false);
  assert.equal(isZoomResetKey({ key: "z", target: { tagName: "TEXTAREA" } }), false);
  assert.equal(isZoomResetKey({ key: "z", target: { isContentEditable: true } }), false);
  assert.equal(isZoomResetKey({ key: "z", target: canvas, metaKey: true }), false);
  assert.equal(isZoomResetKey({ key: "z", target: canvas, ctrlKey: true }), false);
  assert.equal(isZoomResetKey({ key: "z", target: canvas, altKey: true }), false);
  assert.equal(isZoomResetKey({ key: "z", target: canvas, repeat: true }), false);
  assert.equal(isZoomResetKey({ key: "e", target: canvas }), false);
  // R is the held turn-right key: turning never throws away the chosen zoom.
  assert.equal(isZoomResetKey({ key: "r", target: canvas }), false);
});

/* OpenPlayers seat flow: while seated, Esc leaves the table and nothing else fires. */

test("seated, Esc leaves the table instead of the casino", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", atPlaza: false, seated: true })), ["leave-table"]);
});

test("seated, an open panel still takes Esc first, and a repeated Esc never leaves the table", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", panelsOpen: true, seated: true })), ["close-panels"]);
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", seated: true, repeat: true })), []);
});

test("seated, E, Enter and G do nothing in the world", () => {
  for (const key of ["e", "Enter", "g"]) {
    assert.deepEqual(shellKeyActions(shell({ key, hasTarget: true, canCollectSeal: true, seated: true })), [], key);
  }
});

test("a key that activated a target is consumed, so the same Enter never clicks a button focused by the activation", () => {
  assert.equal(consumesKey(["activate-target"]), true);
  assert.equal(consumesKey([]), false);
  assert.equal(consumesKey(["collect-seal"]), false);
  assert.equal(consumesKey(["leave-table"]), false);
});

/* W5 postcards: P toggles photo mode, handled exactly as G is. */

test("P toggles the postcard", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "p" })), ["toggle-postcard"]);
  assert.deepEqual(shellKeyActions(shell({ key: "P" })), ["toggle-postcard"]);
  assert.deepEqual(shellKeyActions(shell({ key: "p", atPlaza: false, target: el("BUTTON") })), ["toggle-postcard"]);
});

test("P never fires while typing, with a modifier, on auto-repeat or seated at a table", () => {
  for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) assert.deepEqual(shellKeyActions(shell({ key: "p", target: el(tag) })), [], tag);
  assert.deepEqual(shellKeyActions(shell({ key: "p", target: el("DIV", true) })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "p", metaKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "p", ctrlKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "p", altKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "p", repeat: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "p", seated: true })), []);
});

test("toggling the postcard does not consume the key", () => {
  assert.equal(consumesKey(["toggle-postcard"]), false);
});

/* Emotes: 1 to 4, handled exactly as G and P are. */

test("1 to 4 emote, and the keys are the emote list's own", async () => {
  const { EMOTES } = await import("../world/emotes.ts");
  const { EMOTE_KEYS } = await import("./keys.ts");
  assert.deepEqual([...EMOTE_KEYS], EMOTES.map((e) => e.key));
  for (const key of EMOTE_KEYS) {
    assert.deepEqual(shellKeyActions(shell({ key })), ["emote"], key);
    assert.deepEqual(shellKeyActions(shell({ key, atPlaza: false, hasTarget: true, target: el("BUTTON") })), ["emote"], `${key} from a focused button, at a door`);
  }
});

test("no other key emotes: not 0, 5 to 9, or a shifted digit", () => {
  for (const key of ["0", "5", "6", "7", "8", "9", "!", "@", "#", "$", "F1"]) assert.deepEqual(shellKeyActions(shell({ key })), [], key);
});

test("a digit typed into the chat or a form never emotes", () => {
  for (const key of ["1", "2", "3", "4"]) {
    for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) assert.deepEqual(shellKeyActions(shell({ key, target: el(tag) })), [], `${key} in ${tag}`);
    assert.deepEqual(shellKeyActions(shell({ key, target: el("DIV", true) })), [], `${key} in editable content`);
  }
});

test("a digit never emotes with a modifier, on auto-repeat or seated at a poker table", () => {
  for (const key of ["1", "2", "3", "4"]) {
    assert.deepEqual(shellKeyActions(shell({ key, metaKey: true })), [], key);
    assert.deepEqual(shellKeyActions(shell({ key, ctrlKey: true })), [], key);
    assert.deepEqual(shellKeyActions(shell({ key, altKey: true })), [], key);
    assert.deepEqual(shellKeyActions(shell({ key, repeat: true })), [], `${key} held down`);
    assert.deepEqual(shellKeyActions(shell({ key, seated: true, atPlaza: false })), [], `${key} at the table`);
  }
});

test("emoting does not consume the key", () => {
  assert.equal(consumesKey(["emote"]), false);
});

test("E asks the town guide for the next tip only while the guide is talking, and never Enter", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "e", guideTalking: true })), ["next-tip"]);
  assert.deepEqual(shellKeyActions(shell({ key: "E", guideTalking: true, target: el("BUTTON") })), ["next-tip"], "also with the card's button focused");
  assert.deepEqual(shellKeyActions(shell({ key: "e" })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "e", guideTalking: false })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "Enter", guideTalking: true })), []);
});

test("a door or a seal in reach takes E before the guide does", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "e", guideTalking: true, hasTarget: true })), ["activate-target"]);
  assert.deepEqual(shellKeyActions(shell({ key: "e", guideTalking: true, canCollectSeal: true })), ["collect-seal"]);
});

test("the next tip never comes on auto-repeat, with a modifier, while typing or seated at a table", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "e", guideTalking: true, repeat: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "e", guideTalking: true, ctrlKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "e", guideTalking: true, target: el("INPUT") })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "e", guideTalking: true, seated: true })), []);
  assert.equal(consumesKey(shellKeyActions(shell({ key: "e", guideTalking: true }))), false);
});

/* The town map: M opens and closes it, handled as G is, but only in the square it draws. */

test("M toggles the town map in the square", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "m" })), ["toggle-map"]);
  assert.deepEqual(shellKeyActions(shell({ key: "M", target: el("BUTTON") })), ["toggle-map"]);
  assert.deepEqual(shellKeyActions(shell({ key: "m", panelsOpen: true })), ["toggle-map"]);
});

test("M never fires outside the square, while typing, with a modifier, on auto-repeat or seated at a table", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "m", atPlaza: false })), []);
  for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) assert.deepEqual(shellKeyActions(shell({ key: "m", target: el(tag) })), [], tag);
  assert.deepEqual(shellKeyActions(shell({ key: "m", target: el("DIV", true) })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "m", metaKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "m", ctrlKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "m", altKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "m", repeat: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "m", seated: true })), []);
  assert.equal(consumesKey(shellKeyActions(shell({ key: "m" }))), false);
});

/* Landmark plaques: F reads the plaque of the landmark in reach, and puts it away again. */

test("F reads the plaque on offer, in either case and with a button focused", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "f", canReadPlaque: true })), ["read-plaque"]);
  assert.deepEqual(shellKeyActions(shell({ key: "F", canReadPlaque: true })), ["read-plaque"]);
  assert.deepEqual(shellKeyActions(shell({ key: "f", canReadPlaque: true, target: el("BUTTON") })), ["read-plaque"]);
});

test("F does nothing with no plaque on offer: on arrival, between landmarks, inside a building", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "f" })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "f", canReadPlaque: false, hasTarget: true, canCollectSeal: true })), []);
});

test("F never fires while typing, with a modifier, on auto-repeat or seated at a table", () => {
  for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) assert.deepEqual(shellKeyActions(shell({ key: "f", canReadPlaque: true, target: el(tag) })), [], tag);
  assert.deepEqual(shellKeyActions(shell({ key: "f", canReadPlaque: true, target: el("DIV", true) })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "f", canReadPlaque: true, metaKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "f", canReadPlaque: true, ctrlKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "f", canReadPlaque: true, altKey: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "f", canReadPlaque: true, repeat: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "f", canReadPlaque: true, seated: true })), []);
});

test("an open plaque is a panel to Esc: it closes first, and the place is not left", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", panelsOpen: true, canReadPlaque: true })), ["close-panels"]);
  assert.equal(consumesKey(["read-plaque"]), false);
});

/* The Market Corner: seated facing the big screen, E (or Enter) opens the tips and Esc stands up. */

test("seated at the Market Corner, E and Enter open the tips; Esc stands up after any open panel", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "e", seated: true, marketSeated: true })), ["open-market"]);
  assert.deepEqual(shellKeyActions(shell({ key: "Enter", seated: true, marketSeated: true })), ["open-market"]);
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", seated: true, marketSeated: true })), ["leave-table"]);
  assert.deepEqual(shellKeyActions(shell({ key: "Escape", seated: true, marketSeated: true, panelsOpen: true })), ["close-panels"]);
});

test("seated at the Market Corner, nothing else fires: no repeat, no typing, no Enter on a button, no world keys", () => {
  assert.deepEqual(shellKeyActions(shell({ key: "e", seated: true, marketSeated: true, repeat: true })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "e", seated: true, marketSeated: true, target: el("INPUT") })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "Enter", seated: true, marketSeated: true, target: el("BUTTON") })), []);
  assert.deepEqual(shellKeyActions(shell({ key: "e", seated: true, marketSeated: true, metaKey: true })), []);
  for (const key of ["g", "p", "1", "m", "f"]) assert.deepEqual(shellKeyActions(shell({ key, seated: true, marketSeated: true })), [], key);
  assert.deepEqual(shellKeyActions(shell({ key: "e", marketSeated: true })), [], "standing, marketSeated alone means nothing");
});
