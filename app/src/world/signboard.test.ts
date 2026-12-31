import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ACCENT } from "../net/api/world.ts";
import {
  FALLBACK_SIGN_NAME,
  SIGN_DEFAULT_ACCENT,
  SIGN_MAX_CHARS,
  CARVED_GILT,
  SHOP_CATEGORIES,
  SHOP_GLYPHS,
  carvedSignKey,
  carvedSignSpec,
  paintCarvedSignboard,
  paintSignboard,
  shopCategory,
  safeSignText,
  signboardSpec,
  type SignCanvas,
} from "./signboard.ts";

const record = (over: Partial<{ merchantName: string; accent: string; nervixpayConfirmed: boolean }> = {}) =>
  Object.freeze({ merchantName: "Lantern Books", accent: "#c98b3a", nervixpayConfirmed: true, ...over });

test("the spec carries the name, the accent and a visible seal", () => {
  const spec = signboardSpec(record());
  assert.equal(spec.text.value, "Lantern Books");
  assert.equal(spec.background, "#c98b3a");
  assert.ok(spec.seal);
  assert.equal(spec.seal.label, "confirmed");
});

test("a merchant NervixPay did not confirm gets no seal, whatever else is said about it", () => {
  assert.equal(signboardSpec(record({ nervixpayConfirmed: false })).seal, null);
  const seeded = { merchantName: "OpenGames", accent: "#4a5fa8", verified: true };
  assert.equal(signboardSpec(seeded).seal, null, "verified alone, as seeds set it");
});

test("a malformed accent falls back to the world directory default", () => {
  assert.equal(SIGN_DEFAULT_ACCENT, DEFAULT_ACCENT);
  for (const accent of ["red", "#fff", "#12345g", "url(x)", ""]) {
    assert.equal(signboardSpec(record({ accent })).background, DEFAULT_ACCENT, accent);
  }
});

test("text colour contrasts with the accent", () => {
  assert.equal(signboardSpec(record({ accent: "#101010" })).text.colour, "#f6efe0");
  assert.equal(signboardSpec(record({ accent: "#f0f0f0" })).text.colour, "#1d1a16");
});

test("long names are truncated with an ellipsis and shrink the font", () => {
  const long = "Copper Kettle Tea and Spice Emporium of the Merchant Quarter";
  const spec = signboardSpec(record({ merchantName: long }));
  const chars = Array.from(spec.text.value);
  assert.equal(chars.length, SIGN_MAX_CHARS);
  assert.equal(chars.at(-1), "…");
  assert.ok(spec.text.size < signboardSpec(record({ merchantName: "Atlas" })).text.size);
});

test("truncation counts code points, so an emoji is never split", () => {
  const name = "😀".repeat(SIGN_MAX_CHARS + 4);
  const value = signboardSpec(record({ merchantName: name })).text.value;
  assert.ok(!/[\uD800-\uDBFF]$/.test(value.slice(0, -1)), "no lone high surrogate before the ellipsis");
  assert.equal(Array.from(value).length, SIGN_MAX_CHARS);
});

test("safe text strips control, bidi-override and zero-width characters and collapses spaces", () => {
  assert.equal(safeSignText("  Juniper\u0000‮ Florist​\n\t "), "Juniper Florist");
  assert.equal(safeSignText("<b>Atlas</b>"), "<b>Atlas</b>", "canvas text is not HTML; it is drawn literally");
});

test("an empty or non-string name falls back to a neutral label", () => {
  assert.equal(signboardSpec(record({ merchantName: "​  \u0007" })).text.value, FALLBACK_SIGN_NAME);
  assert.equal(signboardSpec({ merchantName: undefined as unknown as string, accent: "#123456", nervixpayConfirmed: true }).text.value, FALLBACK_SIGN_NAME);
});

test("canvas size follows the sign anchor aspect", () => {
  const spec = signboardSpec(record(), { size: [2.0, 0.5] });
  assert.equal(spec.width, 512);
  assert.equal(spec.height, 128);
  const fallback = signboardSpec(record(), { size: [0, -1] });
  assert.ok(fallback.height > 0 && fallback.height <= fallback.width);
});

test("the spec is frozen and the input is not mutated", () => {
  const input = { merchantName: "  Atlas  ", accent: "#3f6f8f", nervixpayConfirmed: true };
  const spec = signboardSpec(input);
  assert.ok(Object.isFrozen(spec) && Object.isFrozen(spec.text));
  assert.equal(input.merchantName, "  Atlas  ");
});

function fakeCanvas(): { canvas: SignCanvas; calls: string[] } {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, key: string) => (...args: unknown[]) => calls.push(`${key}:${JSON.stringify(args)}`),
    set: (_t, key: string, value) => (calls.push(`${key}=${String(value)}`), true),
  });
  return { canvas: { width: 0, height: 0, getContext: () => ctx as never }, calls };
}

test("paintSignboard sizes the canvas and draws the name and seal", () => {
  const { canvas, calls } = fakeCanvas();
  const spec = signboardSpec(record());
  assert.equal(paintSignboard(canvas, spec), true);
  assert.equal(canvas.width, spec.width);
  assert.equal(canvas.height, spec.height);
  assert.ok(calls.some((c) => c.startsWith("fillText:") && c.includes("Lantern Books")));
  assert.ok(calls.some((c) => c.startsWith("arc:")), "seal drawn");
});

test("paintSignboard without a seal draws no arc; without a 2d context it reports false", () => {
  const { canvas, calls } = fakeCanvas();
  paintSignboard(canvas, signboardSpec(record({ nervixpayConfirmed: false })));
  assert.ok(!calls.some((c) => c.startsWith("arc:")));
  assert.equal(paintSignboard({ width: 0, height: 0, getContext: () => null }, signboardSpec(record())), false);
});

test("shop categories are inferred from name keywords, with a general fallback", () => {
  assert.equal(shopCategory("Lantern Books"), "books");
  assert.equal(shopCategory("Copper Kettle Tea House"), "drink");
  assert.equal(shopCategory("Juniper Florist"), "flowers");
  assert.equal(shopCategory("Test Builder"), "builder");
  assert.equal(shopCategory("OpenPlayers"), "general");
  assert.equal(shopCategory(42), "general");
});

test("every category has a single-glyph emblem", () => {
  for (const category of SHOP_CATEGORIES) {
    const glyph = SHOP_GLYPHS[category];
    assert.equal(typeof glyph, "string", category);
    assert.equal(Array.from(glyph).length, 1, category);
  }
  assert.ok(Object.isFrozen(SHOP_GLYPHS));
});

test("the carved sign spec has a gilt border, a serif name and the emblem on the left", () => {
  const spec = carvedSignSpec({ label: "Lantern Books", accent: "#c98b3a" });
  assert.equal(spec.border.colour, CARVED_GILT);
  assert.match(spec.text.font, /serif/);
  assert.equal(spec.text.value, "Lantern Books");
  assert.equal(spec.emblem.glyph, SHOP_GLYPHS.books);
  assert.ok(spec.emblem.x < spec.text.x, "emblem sits left of the name");
  assert.ok(spec.text.x + spec.text.maxWidth / 2 <= spec.width - spec.border.width, "the name stays inside the border");
  assert.equal(spec.accent, "#c98b3a");
});

test("carved sign falls back on bad input and shrinks long names", () => {
  const spec = carvedSignSpec({ label: "", accent: "nope" });
  assert.equal(spec.text.value, FALLBACK_SIGN_NAME);
  assert.equal(spec.accent, SIGN_DEFAULT_ACCENT);
  const long = carvedSignSpec({ label: "Copper Kettle Tea and Spice Emporium", accent: "#123456" });
  assert.ok(long.text.size < spec.text.size);
  assert.equal(carvedSignKey({ label: "A", accent: "#123456" }), carvedSignKey({ label: "A", accent: "#123456" }));
  assert.notEqual(carvedSignKey({ label: "A", accent: "#123456" }), carvedSignKey({ label: "A", accent: "#654321" }));
});

test("paintCarvedSignboard sizes the canvas and draws the name and emblem", () => {
  const drawn: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : k === "fillText" ? (s: string) => drawn.push(s) : k === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => undefined),
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  const canvas: SignCanvas = { width: 0, height: 0, getContext: () => ctx as unknown as CanvasRenderingContext2D };
  const spec = carvedSignSpec({ label: "Lantern Books", accent: "#c98b3a" });
  assert.equal(paintCarvedSignboard(canvas, spec), true);
  assert.equal(canvas.width, spec.width);
  assert.equal(canvas.height, spec.height);
  assert.ok(drawn.includes("Lantern Books"));
  assert.ok(drawn.includes(spec.emblem.glyph));
  assert.equal(paintCarvedSignboard({ width: 0, height: 0, getContext: () => null }, spec), false);
});
