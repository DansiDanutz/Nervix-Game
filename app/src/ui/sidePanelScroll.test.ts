// Run from app/: node --test src/ui/sidePanelScroll.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { scrollToShow } from "./sidePanelScroll.ts";

// The side sheet of a 390x640 phone: its room runs from 160px to 418px down the screen.
const SHEET = Object.freeze({ top: 160, bottom: 418 });

test("a panel already whole in the column does not move it", () => {
  assert.equal(scrollToShow(SHEET, { top: 160, bottom: 418 }), 0);
  assert.equal(scrollToShow(SHEET, { top: 200, bottom: 300 }), 0);
});

test("a panel opened below the fold is brought up until its foot shows", () => {
  // Appearance opened under the other rows: 376px down, 258px tall.
  assert.equal(scrollToShow(SHEET, { top: 376, bottom: 634 }), 634 - 418);
  // Whole afterwards: the foot is on the sheet's last line and the head is still in it.
  const by = scrollToShow(SHEET, { top: 376, bottom: 634 });
  assert.ok(376 - by >= SHEET.top && 634 - by <= SHEET.bottom);
});

test("a panel scrolled above the column is brought down to its head", () => {
  assert.equal(scrollToShow(SHEET, { top: 40, bottom: 200 }), 40 - 160);
});

test("a panel taller than the column shows its head, never scrolls past it", () => {
  // Controls and accessibility in a desktop column: 724px tall in a 668px room.
  const column = { top: 72, bottom: 740 };
  assert.equal(scrollToShow(column, { top: 679, bottom: 1403 }), 679 - 72);
  assert.equal(scrollToShow(column, { top: 72, bottom: 796 }), 0, "its head is at the top already");
  assert.equal(scrollToShow(column, { top: -100, bottom: 624 }), -100 - 72);
});

test("rounding inside a pixel does not move the column", () => {
  assert.equal(scrollToShow(SHEET, { top: 159.6, bottom: 418.4 }), 0);
});
