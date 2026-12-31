import assert from "node:assert/strict";
import test from "node:test";
import { detailFor, firstTier, isTouchDevice, laterDetail, type DeviceFacts } from "./squareDetail.ts";

const DESKTOP: DeviceFacts = Object.freeze({ finePointer: true, coarsePrimary: false, touchPoints: 0, memoryGb: 8, maxTexture: 16384, override: "auto" });
const PHONE: DeviceFacts = Object.freeze({ finePointer: false, coarsePrimary: true, touchPoints: 5, memoryGb: 8, maxTexture: 16384, override: "auto" });

test("a desktop gets the full square and a phone the light one", () => {
  assert.equal(detailFor(DESKTOP), "full");
  assert.equal(detailFor(PHONE), "light");
});

test("the desktop site on a tablet that claims a mouse-first page still counts as touch", () => {
  const desktopSite: DeviceFacts = { ...PHONE, coarsePrimary: false };
  assert.ok(isTouchDevice(desktopSite));
  assert.equal(detailFor(desktopSite), "light");
  assert.equal(firstTier(desktopSite), "medium");
});

test("a laptop with a touch screen and a trackpad is a desktop", () => {
  assert.equal(detailFor({ ...DESKTOP, touchPoints: 10 }), "full");
  assert.equal(firstTier({ ...DESKTOP, touchPoints: 10 }), "ultra");
});

test("little memory or a small GPU gets the light square", () => {
  assert.equal(detailFor({ ...DESKTOP, memoryGb: 4 }), "light");
  assert.equal(detailFor({ ...DESKTOP, maxTexture: 4096 }), "light");
  assert.equal(detailFor({ ...DESKTOP, maxTexture: 0 }), "light");
});

test("a browser that does not tell its memory is judged on the rest", () => {
  assert.equal(detailFor({ ...DESKTOP, memoryGb: undefined }), "full");
});

test("the viewer's own choice wins, except over what the GPU can hold", () => {
  assert.equal(detailFor({ ...PHONE, override: "high" }), "full");
  assert.equal(detailFor({ ...DESKTOP, override: "low" }), "light");
  assert.equal(detailFor({ ...PHONE, override: "ultra", maxTexture: 4096 }), "light");
});

test("later sections drop to light once the frame rate has fallen, and never climb", () => {
  assert.equal(laterDetail("full", "high"), "full");
  assert.equal(laterDetail("full", "medium"), "light");
  assert.equal(laterDetail("light", "ultra"), "light");
});
