/**
 * The landmarks contract (../landmarks.json): the landmark ids of each district, in guide order.
 * The server validates journal entries against it and the client's LANDMARKS list is pinned to it.
 *
 * This test sits beside the district registry because every landmark names its district, and
 * because CI's world job runs this folder's tests. The drift test against the client's list
 * belongs to the client lane (app/src/world/landmarks.test.ts).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DEFAULT_DISTRICT_ID, loadRegistry } from "./district-registry.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const contract = JSON.parse(readFileSync(join(HERE, "..", "landmarks.json"), "utf8"));
/** Lower-case ids of at most 64 characters: the shape the journal table also checks. */
const ID = /^[a-z][a-z0-9_-]{0,63}$/;

test("landmarks is a frozen, versioned contract with a note", () => {
  assert.equal(contract.contract, "landmarks");
  assert.equal(contract.version, 1);
  assert.equal(contract.frozen, true);
  assert.ok(typeof contract.note === "string" && contract.note.length > 0);
  assert.deepEqual(Object.keys(contract), ["contract", "version", "frozen", "note", "landmarks"]);
});

test("every landmark is an id and a district, and nothing else", () => {
  assert.ok(Array.isArray(contract.landmarks) && contract.landmarks.length > 0);
  for (const landmark of contract.landmarks) {
    assert.deepEqual(Object.keys(landmark), ["id", "district"], JSON.stringify(landmark));
    assert.match(landmark.id, ID);
  }
});

test("landmark ids are unique across every district", () => {
  const ids = contract.landmarks.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("every landmark belongs to a registered district, by its canonical id", () => {
  const registry = loadRegistry(HERE);
  assert.deepEqual(registry.errors, []);
  for (const { id, district } of contract.landmarks) assert.ok(registry.ids.includes(district), `${id}: ${district}`);
});

test("version 1 is the seven landmarks of the arrival district, in guide order", () => {
  assert.deepEqual(contract.landmarks.map((l) => l.id), ["compass-rose", "fountain", "cafe", "casino", "arcade", "merchant-house", "street-arch"]);
  assert.deepEqual([...new Set(contract.landmarks.map((l) => l.district))], [DEFAULT_DISTRICT_ID]);
});
