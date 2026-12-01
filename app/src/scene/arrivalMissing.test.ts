import test from "node:test";
import assert from "node:assert/strict";
import { arrivalFailedMessage, missingArrivalMessage } from "./arrivalMissing.ts";

const PLAZA = { glb: "nervix_arrival_square.glb" };

test("no message while the layout is still loading or when the district has an arrival square", () => {
  assert.equal(missingArrivalMessage(null, "/slice/"), null);
  assert.equal(missingArrivalMessage({ plaza: PLAZA }, "/slice/"), null);
});

test("a district manifest without runtime_layout.plaza is an error naming the manifest, never a legacy scene", () => {
  const message = missingArrivalMessage({ plaza: undefined }, "/districts/test_annex/");
  assert.ok(message);
  assert.match(message, /runtime_layout\.plaza/);
  assert.match(message, /\/districts\/test_annex\/manifest\.json/);
  assert.doesNotMatch(message, /legacy/i);
});

test("a failed arrival square says what failed and promises no legacy district", () => {
  const message = arrivalFailedMessage("HTTP 404");
  assert.match(message, /Arrival square failed to load \(HTTP 404\)/);
  assert.doesNotMatch(message, /legacy/i);
});
