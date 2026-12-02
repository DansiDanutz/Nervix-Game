// Run from app/: node --test src/world/postcard.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  BAND_RATIO, MAX_LONG_EDGE_PX, PLAZA_NAME, POSTCARD_OFF,
  canSavePostcard, createPostcardStore, enterPostcard, isPostcardOn, leavePostcard, postcardCaption, postcardFailed, postcardFailureMessage,
  postcardFileName, postcardPlaceName, postcardSaved, postcardSize, postcardStatus, startPostcardSave, togglePostcard,
  type PostcardState,
} from "./postcard.ts";

const door = (label: string) => ({ id: "d1", propertyId: "prop_test", owner: "usr_test", label, position: [0, 0, 0], colour: "#fff", trim: "#000" });

/* Where the postcard is from. */

test("the plaza is Fountain Square, the venue carries its label and a house its own name", () => {
  assert.equal(PLAZA_NAME, "Fountain Square");
  assert.equal(postcardPlaceName({ kind: "plaza" }, "OpenPlayers Casino"), "Fountain Square");
  assert.equal(postcardPlaceName({ kind: "venue", id: "openpoker" }, "OpenPlayers Casino"), "OpenPlayers Casino");
  assert.equal(postcardPlaceName({ kind: "house", door: door("Olive & Thyme"), from: "plaza" }, "OpenPlayers Casino"), "Olive & Thyme");
});

/* The caption. */

test("the caption greets from the place and names the world", () => {
  assert.equal(postcardCaption("Fountain Square"), "Greetings from Fountain Square · Nervix World");
  assert.equal(postcardCaption("Fountain Square", null), "Greetings from Fountain Square · Nervix World");
});

test("a landmark the player stands at comes before the place", () => {
  assert.equal(postcardCaption("Fountain Square", "The Café"), "Greetings from The Café, Fountain Square · Nervix World");
});

test("a landmark that only repeats the place is not said twice", () => {
  assert.equal(postcardCaption("Fountain Square", "fountain square"), "Greetings from Fountain Square · Nervix World");
});

test("with no usable name the caption still greets from the world", () => {
  assert.equal(postcardCaption(""), "Greetings from Nervix World");
  assert.equal(postcardCaption("   ", " \n "), "Greetings from Nervix World");
});

test("a merchant's label is one tidy line: no line breaks, control characters or runs of spaces", () => {
  assert.equal(postcardCaption("  Olive\n&\tThyme \u0007 Deli  "), "Greetings from Olive & Thyme Deli · Nervix World");
});

test("a very long name is cut with an ellipsis, on whole characters", () => {
  const caption = postcardCaption("😀".repeat(200));
  const name = caption.replace("Greetings from ", "").replace(" · Nervix World", "");
  assert.equal([...name].length, 48);
  assert.ok(name.endsWith("…"));
  assert.ok([...name].slice(0, -1).every((c) => c === "😀"), "no emoji was cut in half");
});

/* The size of the saved image. */

test("the image is the canvas pixels plus a caption band under them", () => {
  const size = postcardSize(1280, 720);
  assert.deepEqual(size, { width: 1280, height: 797, picture: { width: 1280, height: 720 }, band: { top: 720, height: 77 } });
});

test("the band's height scales with the width", () => {
  assert.equal(postcardSize(1000, 500)?.band.height, Math.round(1000 * BAND_RATIO));
  assert.equal(postcardSize(2000, 500)?.band.height, Math.round(2000 * BAND_RATIO));
  assert.equal(postcardSize(640, 1136)?.band.height, Math.round(640 * BAND_RATIO));
});

test("a canvas wider than the cap is scaled down so the long edge is 2560 px", () => {
  const size = postcardSize(3344, 1882);
  assert.equal(MAX_LONG_EDGE_PX, 2560);
  assert.equal(size?.width, 2560);
  assert.equal(size?.picture.height, 1441);
  assert.equal(size?.band.height, 154);
  assert.equal(size?.height, 1595);
});

test("a tall canvas is capped on its height, band included", () => {
  const size = postcardSize(1440, 3120);
  assert.ok(size);
  assert.equal(size.height, size.picture.height + size.band.height);
  assert.ok(size.height <= MAX_LONG_EDGE_PX);
  assert.ok(size.height >= MAX_LONG_EDGE_PX - 2, `the long edge uses the cap (${size.height})`);
  assert.ok(Math.abs(size.picture.width / size.picture.height - 1440 / 3120) < 0.001, "the picture keeps its shape");
});

test("every size is whole pixels, never above the cap, never upscaled, and keeps the picture's shape", () => {
  const edges = [1, 2, 37, 320, 375, 720, 941, 1280, 1672, 2559, 2560, 2561, 3840, 5120, 16384];
  for (const w of edges) {
    for (const h of edges) {
      const size = postcardSize(w, h);
      assert.ok(size, `${w}x${h}`);
      const all = [size.width, size.height, size.picture.width, size.picture.height, size.band.top, size.band.height];
      assert.ok(all.every((n) => Number.isInteger(n) && n >= 1), `${w}x${h}: ${JSON.stringify(size)}`);
      assert.ok(Math.max(size.width, size.height) <= MAX_LONG_EDGE_PX, `${w}x${h}: ${JSON.stringify(size)}`);
      assert.equal(size.picture.width, size.width);
      assert.equal(size.band.top, size.picture.height);
      assert.equal(size.height, size.picture.height + size.band.height);
      assert.ok(size.picture.width <= w && size.picture.height <= h, `${w}x${h} is never upscaled`);
    }
  }
});

test("a canvas with no pixels has no postcard", () => {
  for (const [w, h] of [[0, 720], [1280, 0], [-1, 720], [Number.NaN, 720], [1280, Number.POSITIVE_INFINITY], [12.5, 720]]) {
    assert.equal(postcardSize(w, h), null, `${w}x${h}`);
  }
});

test("the size is frozen", () => {
  const size = postcardSize(1280, 720)!;
  assert.ok(Object.isFrozen(size) && Object.isFrozen(size.picture) && Object.isFrozen(size.band));
});

/* The file name. */

const AT = new Date(2026, 11, 2, 6, 15, 42); // local time, as the player's clock shows it

test("the file name is the world, the place and the local date and time", () => {
  assert.equal(postcardFileName("Fountain Square", AT), "nervix-world-fountain-square-20261202-0615.png");
});

test("the file is named after the landmark when the player stands at one", () => {
  assert.equal(postcardFileName("Fountain Square", AT, "The Café"), "nervix-world-the-cafe-20261202-0615.png");
  assert.equal(postcardFileName("Fountain Square", AT, "  "), "nervix-world-fountain-square-20261202-0615.png");
});

test("single-digit months, days, hours and minutes are padded", () => {
  assert.equal(postcardFileName("Fountain Square", new Date(2027, 0, 5, 9, 3)), "nervix-world-fountain-square-20270105-0903.png");
});

test("a hostile or odd label can only ever give lower-case letters, digits and hyphens", () => {
  const names = ["../../etc/passwd", "<script>alert(1)</script>", "a/b\\c:d*e?f\"g<h>i|j", "CON", "  ..  ", "naïve Ünïcode Señor", "😀 shop 😀", "a".repeat(500), "x\u0000y\r\nz"];
  for (const name of names) {
    const file = postcardFileName(name, AT);
    assert.match(file, /^nervix-world-[a-z0-9]+(-[a-z0-9]+)*-20261202-0615\.png$/, `${JSON.stringify(name)} -> ${file}`);
    assert.ok(file.length <= 100, `${file.length} characters`);
  }
  assert.equal(postcardFileName("naïve Ünïcode Señor", AT), "nervix-world-naive-unicode-senor-20261202-0615.png");
  assert.equal(postcardFileName("../../etc/passwd", AT), "nervix-world-etc-passwd-20261202-0615.png");
});

test("a name with nothing usable in it becomes \"postcard\"", () => {
  assert.equal(postcardFileName("", AT), "nervix-world-postcard-20261202-0615.png");
  assert.equal(postcardFileName("😀😀", AT), "nervix-world-postcard-20261202-0615.png");
});

test("an invalid date leaves the stamp out instead of writing NaN", () => {
  assert.equal(postcardFileName("Fountain Square", new Date(Number.NaN)), "nervix-world-fountain-square.png");
});

/* Photo-mode states: off -> framing -> saving -> saved | failed, and back. */

const framing = enterPostcard(POSTCARD_OFF);
const saving = startPostcardSave(framing);

test("photo mode starts off and P or the menu entry turns it on", () => {
  assert.deepEqual(POSTCARD_OFF, { phase: "off", detail: null });
  assert.equal(isPostcardOn(POSTCARD_OFF), false);
  assert.equal(framing.phase, "framing");
  assert.equal(isPostcardOn(framing), true);
  assert.equal(togglePostcard(POSTCARD_OFF).phase, "framing");
});

test("entering twice changes nothing", () => {
  assert.equal(enterPostcard(framing), framing);
  assert.equal(enterPostcard(saving), saving);
});

test("P again, Esc or Done leaves from any state", () => {
  const states: PostcardState[] = [framing, saving, postcardSaved(saving, "a.png"), postcardFailed(saving, "blank")];
  for (const state of states) {
    assert.deepEqual(leavePostcard(state), POSTCARD_OFF, state.phase);
    assert.deepEqual(togglePostcard(state), POSTCARD_OFF, state.phase);
  }
  assert.equal(leavePostcard(POSTCARD_OFF), POSTCARD_OFF);
});

test("saving starts from framing, and again after a save or a failure", () => {
  assert.equal(saving.phase, "saving");
  assert.equal(startPostcardSave(postcardSaved(saving, "a.png")).phase, "saving");
  assert.equal(startPostcardSave(postcardFailed(saving, "blank")).phase, "saving");
});

test("a save cannot start while off or while one is running", () => {
  assert.equal(startPostcardSave(POSTCARD_OFF), POSTCARD_OFF);
  assert.equal(startPostcardSave(saving), saving);
  assert.equal(canSavePostcard(POSTCARD_OFF), false);
  assert.equal(canSavePostcard(saving), false);
  assert.equal(canSavePostcard(framing), true);
  assert.equal(canSavePostcard(postcardSaved(saving, "a.png")), true);
  assert.equal(canSavePostcard(postcardFailed(saving, "encode")), true);
});

test("a finished save records the file, a failed one the reason", () => {
  assert.deepEqual(postcardSaved(saving, "nervix-world-fountain-square-20261202-0615.png"), { phase: "saved", detail: "nervix-world-fountain-square-20261202-0615.png" });
  assert.deepEqual(postcardFailed(saving, "blank"), { phase: "failed", detail: "blank" });
});

test("a result that arrives after the player left (or with no save running) is ignored", () => {
  assert.equal(postcardSaved(POSTCARD_OFF, "a.png"), POSTCARD_OFF);
  assert.equal(postcardFailed(POSTCARD_OFF, "blank"), POSTCARD_OFF);
  assert.equal(postcardSaved(framing, "a.png"), framing);
  assert.equal(postcardFailed(framing, "blank"), framing);
});

test("transitions return new frozen states and never change the one passed in", () => {
  const before = JSON.stringify(framing);
  const next = startPostcardSave(framing);
  assert.notEqual(next, framing);
  assert.equal(JSON.stringify(framing), before);
  for (const state of [POSTCARD_OFF, framing, next, postcardSaved(next, "a.png"), postcardFailed(next, "blank")]) assert.ok(Object.isFrozen(state));
});

/* What the status line says. */

test("the status line is empty until something happens, then says Saved or why it failed", () => {
  assert.equal(postcardStatus(POSTCARD_OFF), "");
  assert.equal(postcardStatus(framing), "");
  assert.equal(postcardStatus(saving), "Saving…");
  assert.equal(postcardStatus(postcardSaved(saving, "nervix-world-the-cafe-20261202-0615.png")), "Saved nervix-world-the-cafe-20261202-0615.png");
  assert.equal(postcardStatus(postcardFailed(saving, "blank")), postcardFailureMessage("blank"));
});

test("every failure has a plain message with no jargon", () => {
  for (const reason of ["no-canvas", "no-frame", "blank", "encode"] as const) {
    const message = postcardFailureMessage(reason);
    assert.ok(message.length > 10, reason);
    assert.doesNotMatch(message, /WebGL|WebGPU|canvas|buffer|blob|undefined|null/i, message);
  }
});

/* The store the P key, the menu entry and the mode share. */

test("a new store is off; a transition changes it and tells its listeners", () => {
  const store = createPostcardStore();
  const heard: string[] = [];
  store.subscribe(() => heard.push(store.get().phase));
  assert.equal(store.get(), POSTCARD_OFF);
  store.apply(enterPostcard);
  store.apply(startPostcardSave);
  assert.equal(store.get().phase, "saving");
  assert.deepEqual(heard, ["framing", "saving"]);
});

test("a transition that changes nothing tells nobody", () => {
  const store = createPostcardStore();
  let heard = 0;
  store.subscribe(() => (heard += 1));
  store.apply(leavePostcard);
  store.apply(startPostcardSave);
  store.apply((s) => postcardSaved(s, "a.png"));
  assert.equal(heard, 0);
  assert.equal(store.get(), POSTCARD_OFF);
});

test("an unsubscribed listener hears nothing more, and stores do not share state", () => {
  const store = createPostcardStore();
  let heard = 0;
  const unsubscribe = store.subscribe(() => (heard += 1));
  store.apply(enterPostcard);
  unsubscribe();
  store.apply(leavePostcard);
  assert.equal(heard, 1);
  assert.equal(createPostcardStore().get(), POSTCARD_OFF);
});
