import test from "node:test";
import assert from "node:assert/strict";
import { MARKET_ROOM } from "../world/marketRoom.ts";
import { marketScreenModel, SCREEN_LOADING, SCREEN_NO_DATA, type MarketScreenModel } from "../world/marketNotes.ts";
import { parseMarket, type MarketFeed } from "../net/api/market.ts";
import { MARKET_PAYLOAD, marketPayload } from "../../e2e/helpers/marketFixture.ts";
import {
  fitLine,
  marketScreenSpec,
  paintMarketScreen,
  SCREEN_BYLINE,
  SCREEN_HEIGHT,
  SCREEN_TITLE,
  SCREEN_WIDTH,
  TONE_INK,
  wrapText,
  type MarketScreenSpec,
  type Measure,
  type ScreenText,
} from "./marketScreenPaint.ts";

/** A rough proportional font: wide enough that long lines must wrap. */
const measure: Measure = (text, font) => Array.from(text).length * Number(/(\d+)px/.exec(font)![1]) * 0.56;
const COPY = { disclaimer: MARKET_ROOM.disclaimer, tipsScheduleHours: MARKET_ROOM.tipsScheduleHours };
const NOW = Date.parse("2026-12-06T12:00:00.000Z");
const feedOf = (raw: unknown) => parseMarket(raw, MARKET_ROOM.limits) as MarketFeed;
const modelOf = (raw: unknown, now = NOW) => marketScreenModel(feedOf(raw), true, now, COPY);
const byRole = (spec: MarketScreenSpec, role: ScreenText["role"]) => spec.texts.filter((t) => t.role === role);

function assertFits(spec: MarketScreenSpec, label: string) {
  for (const t of spec.texts) {
    const w = measure(t.text, t.font);
    assert.ok(w <= t.maxWidth + 1e-9, `${label}: "${t.text}" is ${w}px in a ${t.maxWidth}px column`);
    assert.ok(t.x >= 0 && t.x + w <= SCREEN_WIDTH + 1e-9, `${label}: "${t.text}" inside the width`);
    assert.ok(t.y >= 0 && t.y + t.size <= SCREEN_HEIGHT, `${label}: "${t.text}" inside the height`);
    assert.ok(t.text.length > 0, `${label}: no empty lines`);
  }
  // Lines that share a column never overlap.
  const columns = new Map<number, ScreenText[]>();
  for (const t of spec.texts.filter((t) => t.role !== "byline")) columns.set(t.maxWidth, [...(columns.get(t.maxWidth) ?? []), t]);
  for (const [width, lines] of columns) {
    const sorted = [...lines].sort((a, b) => a.y - b.y);
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].y >= sorted[i - 1].y + sorted[i - 1].size, `${label}: lines overlap in the ${width}px column`);
  }
}

const disclaimerOf = (spec: MarketScreenSpec) => byRole(spec, "disclaimer").map((t) => t.text).join(" ");

test("the published notes: title, expired status in its colour, headline, setup, market column and the whole disclaimer", () => {
  const spec = marketScreenSpec(modelOf(structuredClone(MARKET_PAYLOAD)), measure);
  assert.ok(Object.isFrozen(spec) && Object.isFrozen(spec.texts) && Object.isFrozen(spec.texts[0]));
  assert.equal([spec.width, spec.height].join("x"), "1024x640");
  assertFits(spec, "published");
  assert.equal(byRole(spec, "title")[0].text, SCREEN_TITLE);
  assert.equal(byRole(spec, "byline")[0].text, SCREEN_BYLINE);
  const status = byRole(spec, "status");
  assert.match(status.map((t) => t.text).join(" "), /^Latest tips \(expired 4 Dec, 08:50 UTC\): new tips come every 12 hours$/);
  assert.ok(status.every((t) => t.colour === TONE_INK.expired));
  assert.equal(byRole(spec, "headline").map((t) => t.text).join(" "), MARKET_PAYLOAD.tips.latest.headline);
  assert.match(byRole(spec, "setup").map((t) => t.text).join(" "), /^BTC SHORT · entry \$52,100 to \$52,200 · stop \$52,500/);
  assert.equal(byRole(spec, "market").length >= 5, true);
  assert.match(byRole(spec, "asof").map((t) => t.text).join(" "), /^Market as of 3 Dec, 21:00 UTC$/);
  assert.equal(disclaimerOf(spec), MARKET_ROOM.disclaimer, "the disclaimer is never cut");
});

test("a fresh brief shows in the current colour", () => {
  const spec = marketScreenSpec(modelOf(marketPayload(NOW, false)), measure);
  assertFits(spec, "fresh");
  assert.ok(byRole(spec, "status").every((t) => t.colour === TONE_INK.current));
  assert.match(byRole(spec, "status")[0].text, /^Latest tips, as of /);
});

test("loading and no data are said in the middle of the screen, with the disclaimer", () => {
  for (const [model, words] of [
    [marketScreenModel(null, false, NOW, COPY), SCREEN_LOADING],
    [marketScreenModel(null, true, NOW, COPY), SCREEN_NO_DATA],
  ] as const) {
    const spec = marketScreenSpec(model, measure);
    assertFits(spec, words);
    const status = byRole(spec, "status");
    assert.equal(status.map((t) => t.text).join(" "), words);
    const w = measure(status[0].text, status[0].font);
    assert.ok(Math.abs(status[0].x + w / 2 - SCREEN_WIDTH / 2) <= 1, "centred");
    assert.equal(byRole(spec, "headline").length + byRole(spec, "setup").length + byRole(spec, "market").length, 0);
    assert.equal(disclaimerOf(spec), MARKET_ROOM.disclaimer);
  }
});

test("the longest text the limits allow still fits: wrapped, then shortened with an ellipsis", () => {
  const raw = marketPayload(NOW, false) as any;
  const L = MARKET_ROOM.limits.text;
  raw.tips.latest.headline = "Sell-off ".repeat(40).slice(0, L.headline);
  raw.tips.latest.regime = "R".repeat(L.regime);
  const setup = raw.tips.latest.setups[0];
  raw.tips.latest.setups = Array.from({ length: 6 }, (_, i) => ({ ...setup, symbol: `${"W".repeat(11)}${i}`, entryLow: 123456789.12, entryHigh: 987654321.98, stopLoss: 555555555.55, riskReward: 12.345, maxLeverage: 125 }));
  raw.market.fearGreed.label = "X".repeat(L.fear_greed_label);
  const model: MarketScreenModel = modelOf(raw);
  const spec = marketScreenSpec(model, measure);
  assertFits(spec, "longest");
  const headline = byRole(spec, "headline");
  assert.equal(headline.length, 3);
  assert.ok(headline[2].text.endsWith("…"));
  assert.ok(byRole(spec, "setup").length >= 1, "at least the first setup shows");
  assert.equal(disclaimerOf(spec), MARKET_ROOM.disclaimer);
});

test("wrap and fit keep to the width, break a word that cannot fit, and never split a surrogate pair", () => {
  const font = "400 20px x";
  const width = 20 * 0.56 * 10;
  assert.deepEqual(wrapText("aaaa bbbb cccc", width, font, measure, 3), ["aaaa bbbb", "cccc"]);
  assert.deepEqual(wrapText("a".repeat(25), width, font, measure, 5), ["a".repeat(10), "a".repeat(10), "a".repeat(5)]);
  assert.deepEqual(wrapText("aaaa bbbb cccc dddd eeee", width, font, measure, 2), ["aaaa bbbb", "cccc dddd…"]);
  assert.equal(fitLine("😀".repeat(30), width, font, measure), `${"😀".repeat(9)}…`);
  assert.equal(fitLine("short", width, font, measure), "short");
  assert.equal(fitLine("anything", 1, font, measure), "");
});

test("the painter draws the background, every rect and every line as text, and needs a 2D context", () => {
  const spec = marketScreenSpec(modelOf(structuredClone(MARKET_PAYLOAD)), measure);
  const calls: string[] = [];
  const ctx = {
    set fillStyle(v: string) { calls.push(`fill ${v}`); },
    set font(_: string) {},
    set textAlign(_: string) {},
    set textBaseline(v: string) { calls.push(`baseline ${v}`); },
    fillRect: (...a: number[]) => calls.push(`rect ${a.join(",")}`),
    fillText: (text: string) => calls.push(`text ${text}`),
  } as unknown as CanvasRenderingContext2D;
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  assert.equal(paintMarketScreen(canvas, spec), true);
  assert.deepEqual([canvas.width, canvas.height], [SCREEN_WIDTH, SCREEN_HEIGHT]);
  assert.equal(calls.filter((c) => c.startsWith("rect")).length, spec.rects.length + 1);
  assert.deepEqual(calls.filter((c) => c.startsWith("text ")).map((c) => c.slice(5)), spec.texts.map((t) => t.text));
  assert.ok(calls.includes("baseline top"));
  assert.equal(paintMarketScreen({ width: 0, height: 0, getContext: () => null }, spec), false);
});
