// Run from app/: node --test src/scene/elementSlot.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createElementSlot } from "./elementSlot.ts";

const a = { id: "a" };
const b = { id: "b" };

test("the slot holds the element its ref was given", () => {
  const slot = createElementSlot<object>();
  assert.equal(slot.current(), null);
  slot.ref(a);
  assert.equal(slot.current(), a);
});

test("a late detach of the old element never clears the newer one (StrictMode remount)", () => {
  const slot = createElementSlot<object>();
  const detachA = slot.ref(a);
  slot.ref(b);
  // The first label root unmounts after the second one committed.
  detachA();
  assert.equal(slot.current(), b);
});

test("detaching the current element empties the slot", () => {
  const slot = createElementSlot<object>();
  const detachA = slot.ref(a);
  detachA();
  assert.equal(slot.current(), null);
});

test("a null attach is ignored and returns a no-op detach", () => {
  const slot = createElementSlot<object>();
  slot.ref(a);
  slot.ref(null)();
  assert.equal(slot.current(), a);
});
