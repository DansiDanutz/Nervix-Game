import test from "node:test";
import assert from "node:assert/strict";
import { createEscapeStack } from "./escapeLayers.ts";
import { shellKeyActions } from "./keys.ts";
import { shellInput, type ShellState } from "./shellInput.ts";

const button = { tagName: "BUTTON" };
const state = (over: Partial<ShellState> = {}): ShellState => ({ placeKind: "house", hasTarget: true, canCollectSeal: false, ...over });
const esc = (target: unknown = button) => ({ key: "Escape", target });

test("in a house, Esc with a visible house-only panel (focus on Send) closes the panel, not the house", () => {
  const stack = createEscapeStack();
  stack.push(() => undefined, () => true);
  assert.deepEqual(shellKeyActions(shellInput(esc(), state(), stack)), ["close-panels"]);
});

test("in a house, a registered but hidden side-column layer does not hold Esc back", () => {
  const stack = createEscapeStack();
  stack.push(() => undefined, () => false);
  assert.deepEqual(shellKeyActions(shellInput(esc(), state(), stack)), ["close-guide", "leave-place"]);
});

test("on the plaza, an open menu takes Esc first", () => {
  const stack = createEscapeStack();
  stack.push(() => undefined);
  const input = shellInput(esc(), state({ placeKind: "plaza", hasTarget: false }), stack);
  assert.equal(input.panelsOpen, true);
  assert.equal(input.atPlaza, true);
  assert.deepEqual(shellKeyActions(input), ["close-panels"]);
});

test("event fields are copied through (Enter on a focused button stays with the button)", () => {
  const input = shellInput({ key: "Enter", target: button, repeat: false, metaKey: false }, state(), createEscapeStack());
  assert.equal(input.key, "Enter");
  assert.equal(input.hasTarget, true);
  assert.deepEqual(shellKeyActions(input), []);
});

test("seated at a poker table, Esc leaves the table", () => {
  const stack = createEscapeStack();
  const input = shellInput(esc(), state({ placeKind: "venue", seated: true }), stack);
  assert.equal(input.seated, true);
  assert.deepEqual(shellKeyActions(input), ["leave-table"]);
});

test("not seated unless the shell says so", () => {
  const input = shellInput(esc(), state({ placeKind: "venue" }), createEscapeStack());
  assert.equal(input.seated, false);
});

test("P toggles the postcard in any place, but not typed into a field", () => {
  const p = (target: unknown) => ({ key: "p", target });
  assert.deepEqual(shellKeyActions(shellInput(p(button), state({ placeKind: "plaza", hasTarget: false }), createEscapeStack())), ["toggle-postcard"]);
  assert.deepEqual(shellKeyActions(shellInput(p(button), state(), createEscapeStack())), ["toggle-postcard"]);
  assert.deepEqual(shellKeyActions(shellInput(p({ tagName: "INPUT" }), state(), createEscapeStack())), []);
});

test("in photo mode Esc closes the postcard layer first, and never also leaves the house", () => {
  const stack = createEscapeStack();
  stack.push(() => undefined);
  assert.deepEqual(shellKeyActions(shellInput(esc(), state(), stack)), ["close-panels"]);
});

test("1 to 4 emote in any place, but not typed into a field and not at a poker table", () => {
  const digit = (key: string, target: unknown) => ({ key, target });
  for (const key of ["1", "2", "3", "4"]) {
    for (const placeKind of ["plaza", "house", "venue"]) {
      assert.deepEqual(shellKeyActions(shellInput(digit(key, button), state({ placeKind, hasTarget: false }), createEscapeStack())), ["emote"], `${key} in ${placeKind}`);
    }
    assert.deepEqual(shellKeyActions(shellInput(digit(key, { tagName: "INPUT" }), state(), createEscapeStack())), [], `${key} typed into the chat`);
    assert.deepEqual(shellKeyActions(shellInput(digit(key, button), state({ placeKind: "venue", seated: true }), createEscapeStack())), [], `${key} seated`);
  }
});

test("an open panel does not swallow an emote key: only Esc belongs to the panel", () => {
  const stack = createEscapeStack();
  stack.push(() => undefined);
  assert.deepEqual(shellKeyActions(shellInput({ key: "1", target: button }, state(), stack)), ["emote"]);
});

test("the town guide is talking only when the shell says so", () => {
  const e = { key: "e", target: null };
  assert.equal(shellInput(e, state({ placeKind: "plaza", hasTarget: false }), createEscapeStack()).guideTalking, false);
  const input = shellInput(e, state({ placeKind: "plaza", hasTarget: false, guideTalking: true }), createEscapeStack());
  assert.equal(input.guideTalking, true);
  assert.deepEqual(shellKeyActions(input), ["next-tip"]);
});

test("F reads a plaque only when the shell says one is on offer", () => {
  const f = { key: "f", target: button };
  const plaza = { placeKind: "plaza", hasTarget: false };
  assert.equal(shellInput(f, state(plaza), createEscapeStack()).canReadPlaque, false);
  assert.deepEqual(shellKeyActions(shellInput(f, state(plaza), createEscapeStack())), []);
  assert.deepEqual(shellKeyActions(shellInput(f, state({ ...plaza, canReadPlaque: true }), createEscapeStack())), ["read-plaque"]);
});

test("Esc with a plaque open closes the plaque and nothing else", () => {
  const stack = createEscapeStack();
  stack.push(() => undefined);
  assert.deepEqual(shellKeyActions(shellInput(esc(), state({ placeKind: "plaza", hasTarget: false, canReadPlaque: true }), stack)), ["close-panels"]);
});

test("seated at the Market Corner is passed through, and is off unless the shell says so", () => {
  const input = shellInput({ key: "e", target: { tagName: "CANVAS" } }, state({ placeKind: "plaza", hasTarget: false, seated: true, marketSeated: true }), createEscapeStack());
  assert.equal(input.marketSeated, true);
  assert.deepEqual(shellKeyActions(input), ["open-market"]);
  assert.equal(shellInput(esc(), state(), createEscapeStack()).marketSeated, false);
});
