import test from "node:test";
import assert from "node:assert/strict";
import { canEnterBusinesses, needsProfile, canProvisionHouse, showsNameChip } from "./access.ts";

test("only completed accounts and subscribers may enter a business", () => {
  assert.equal(canEnterBusinesses("browse"), true);
  assert.equal(canEnterBusinesses("build"), true);
  for (const level of ["explore", "signed_out", "", undefined, null]) assert.equal(canEnterBusinesses(level), false, String(level));
});

test("a signed-up explorer is asked to finish the profile; signed-out and completed users are not", () => {
  assert.equal(needsProfile("explore"), true);
  for (const level of ["signed_out", "browse", "build", undefined]) assert.equal(needsProfile(level), false, String(level));
});

test("only active subscribers ask the server for a house (the route requires build)", () => {
  assert.equal(canProvisionHouse("build"), true);
  for (const level of ["browse", "explore", "signed_out", undefined]) assert.equal(canProvisionHouse(level), false, String(level));
});

test("the name chip waits for the end of the arrival shot, so the first untouched frame stays clean", () => {
  const explorer = { needsName: true, arrivalShotOver: false, cardOpen: false };
  assert.equal(showsNameChip(explorer), false, "first frame: no chip over the arrival view");
  assert.equal(showsNameChip({ ...explorer, arrivalShotOver: true }), true, "after the first steps: the chip appears");
  assert.equal(showsNameChip({ ...explorer, arrivalShotOver: true, cardOpen: true }), false, "never next to the open card");
  assert.equal(showsNameChip({ needsName: false, arrivalShotOver: true, cardOpen: false }), false, "a named player never sees it");
});
