/**
 * The Market Corner's big screen as a paint spec: the screen model's words (world/marketNotes.ts)
 * laid out on a 1024 x 640 canvas, the screen's 1.6 aspect. The tips on the left, the market on the
 * right, the disclaimer along the foot on every state. Every line is wrapped or shortened to its
 * column with the measure passed in (a canvas's measureText in the browser, a fake in tests), so
 * nothing runs off the screen. Text only: it is drawn with fillText, never parsed. Pure and frozen;
 * no runtime imports, so it is unit-tested with Node type stripping. paintMarketScreen() is the
 * only browser-facing part and needs just a canvas with a 2D context.
 */
import type { MarketScreenModel, MarketScreenTone } from "../world/marketNotes";

export type Measure = (text: string, font: string) => number;

export type ScreenRole = "title" | "byline" | "status" | "headline" | "regime" | "label" | "setup" | "market" | "asof" | "note" | "disclaimer";

export interface ScreenText {
  readonly role: ScreenRole;
  readonly text: string;
  /** The line's top-left corner, canvas pixels (drawn with textBaseline "top"). */
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly font: string;
  readonly colour: string;
  /** The widest the line may be. */
  readonly maxWidth: number;
}

export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly fill: string;
}

export interface MarketScreenSpec {
  readonly width: number;
  readonly height: number;
  readonly background: string;
  readonly rects: readonly ScreenRect[];
  readonly texts: readonly ScreenText[];
}

export const SCREEN_WIDTH = 1024;
export const SCREEN_HEIGHT = 640;
export const SCREEN_TITLE = "MARKET CORNER";
export const SCREEN_BYLINE = "Free notes by SemeOS";
export const SCREEN_SETUPS_LABEL = "TOP SETUPS";
export const SCREEN_MARKET_LABEL = "MARKET";
export const SCREEN_NO_DATA_NOTE = "The notes come back when the feed answers. Nothing here is advice.";

const FONT_FAMILY = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const PAD = 32;
const HEADER_H = 76;
const FOOTER_Y = 556;
const BODY_TOP = HEADER_H + 20;
const BODY_BOTTOM = FOOTER_Y - 10;
const LEFT_W = 600;
const RIGHT_X = 672;
const RIGHT_W = SCREEN_WIDTH - RIGHT_X - PAD;
const LINE_GAP = 1.25;
const ELLIPSIS = "…";

const INK = Object.freeze({
  background: "#0f1b29",
  header: "#173a55",
  footer: "#0a121c",
  divider: "#2b4a63",
  title: "#f6efe0",
  byline: "#9fd3c7",
  label: "#9fd3c7",
  body: "#e9eef3",
  dim: "#b4c2cf",
  regime: "#9fb3c8",
  disclaimer: "#e8dcc0",
});

/** The status line's colour says whether the brief is current, expired, or there is none. */
export const TONE_INK: Readonly<Record<MarketScreenTone, string>> = Object.freeze({ current: "#7ee0a1", expired: "#ffb454", none: "#c9d4de" });

const fontOf = (size: number, bold = false) => `${bold ? "700" : "400"} ${size}px ${FONT_FAMILY}`;

/** `text` shortened by code point until it fits, ending in an ellipsis. */
export function fitLine(text: string, maxWidth: number, font: string, measure: Measure): string {
  if (measure(text, font) <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 0 && measure(`${chars.join("").trimEnd()}${ELLIPSIS}`, font) > maxWidth) chars.pop();
  return chars.length > 0 ? `${chars.join("").trimEnd()}${ELLIPSIS}` : "";
}

/** A word too wide for a line on its own is broken by code point. */
function breakWord(word: string, maxWidth: number, font: string, measure: Measure): string[] {
  const parts: string[] = [];
  let part = "";
  for (const ch of Array.from(word)) {
    if (part && measure(part + ch, font) > maxWidth) {
      parts.push(part);
      part = ch;
    } else part += ch;
  }
  return part ? [...parts, part] : parts;
}

/** Greedy word wrap to at most `maxLines`; the last line is shortened with an ellipsis when text is left over. */
export function wrapText(text: string, maxWidth: number, font: string, measure: Measure, maxLines: number): readonly string[] {
  const words = text.split(" ").filter(Boolean).flatMap((w) => (measure(w, font) > maxWidth ? breakWord(w, maxWidth, font, measure) : [w]));
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next, font) > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return Object.freeze(lines);
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = fitLine(`${kept[maxLines - 1]} ${lines[maxLines]}`, maxWidth, font, measure);
  return Object.freeze(kept);
}

interface Block {
  readonly role: ScreenRole;
  readonly text: string;
  readonly size: number;
  readonly bold?: boolean;
  readonly colour: string;
  readonly maxLines: number;
  /** Space above the block, pixels. */
  readonly gap?: number;
}

/** Lays blocks down a column from `top`, dropping whatever would pass `bottom`. */
function column(blocks: readonly Block[], x: number, width: number, top: number, bottom: number, measure: Measure, centre = false): ScreenText[] {
  const out: ScreenText[] = [];
  let y = top;
  for (const b of blocks) {
    if (!b.text) continue;
    const font = fontOf(b.size, b.bold);
    const step = Math.round(b.size * LINE_GAP);
    y += out.length > 0 ? b.gap ?? 0 : 0;
    for (const line of wrapText(b.text, width, font, measure, b.maxLines)) {
      if (y + b.size > bottom) return out;
      const lineX = centre ? Math.round(x + (width - measure(line, font)) / 2) : x;
      out.push(Object.freeze({ role: b.role, text: line, x: lineX, y, size: b.size, font, colour: b.colour, maxWidth: width }));
      y += step;
    }
  }
  return out;
}

function header(measure: Measure): ScreenText[] {
  const byFont = fontOf(22);
  const byline = fitLine(SCREEN_BYLINE, 300, byFont, measure);
  return [
    ...column([{ role: "title", text: SCREEN_TITLE, size: 36, bold: true, colour: INK.title, maxLines: 1 }], PAD, 560, 18, HEADER_H, measure),
    Object.freeze({ role: "byline", text: byline, x: Math.round(SCREEN_WIDTH - PAD - measure(byline, byFont)), y: 28, size: 22, font: byFont, colour: INK.byline, maxWidth: 300 }),
  ];
}

const footer = (model: MarketScreenModel, measure: Measure) =>
  column([{ role: "disclaimer", text: model.disclaimer, size: 18, colour: INK.disclaimer, maxLines: 3 }], PAD, SCREEN_WIDTH - PAD * 2, FOOTER_Y + 8, SCREEN_HEIGHT - 4, measure);

function tipsColumn(model: MarketScreenModel, measure: Measure): ScreenText[] {
  const expired = model.tone === "expired";
  const blocks: Block[] = [
    { role: "status", text: model.status, size: 22, bold: true, colour: TONE_INK[model.tone], maxLines: 2 },
    { role: "headline", text: model.headline, size: 30, bold: true, colour: expired ? INK.dim : INK.body, maxLines: 3, gap: 12 },
    { role: "regime", text: model.regime, size: 22, colour: INK.regime, maxLines: 1, gap: 8 },
    { role: "label", text: model.setups.length > 0 ? SCREEN_SETUPS_LABEL : "", size: 18, bold: true, colour: INK.label, maxLines: 1, gap: 16 },
    ...model.setups.map((text): Block => ({ role: "setup", text, size: 21, colour: expired ? INK.dim : INK.body, maxLines: 2, gap: 6 })),
  ];
  return column(blocks, PAD, LEFT_W, BODY_TOP, BODY_BOTTOM, measure);
}

function marketColumn(model: MarketScreenModel, measure: Measure): ScreenText[] {
  const blocks: Block[] = [
    { role: "label", text: SCREEN_MARKET_LABEL, size: 18, bold: true, colour: INK.label, maxLines: 1 },
    ...model.market.map((text): Block => ({ role: "market", text, size: 23, colour: INK.body, maxLines: 2, gap: 8 })),
    { role: "asof", text: model.marketAsOf, size: 18, colour: INK.dim, maxLines: 2, gap: 14 },
  ];
  return column(blocks, RIGHT_X, RIGHT_W, BODY_TOP, BODY_BOTTOM, measure);
}

function emptyBody(model: MarketScreenModel, measure: Measure): ScreenText[] {
  const blocks: Block[] = [
    { role: "status", text: model.status, size: 36, bold: true, colour: TONE_INK.none, maxLines: 2 },
    { role: "note", text: model.state === "no-data" ? SCREEN_NO_DATA_NOTE : "", size: 22, colour: INK.dim, maxLines: 2, gap: 18 },
  ];
  return column(blocks, PAD, SCREEN_WIDTH - PAD * 2, 230, BODY_BOTTOM, measure, true);
}

/** The paint spec for the screen. The model is never mutated. */
export function marketScreenSpec(model: MarketScreenModel, measure: Measure): MarketScreenSpec {
  const notes = model.state === "notes";
  const rects: ScreenRect[] = [
    { x: 0, y: 0, w: SCREEN_WIDTH, h: HEADER_H, fill: INK.header },
    { x: 0, y: FOOTER_Y, w: SCREEN_WIDTH, h: SCREEN_HEIGHT - FOOTER_Y, fill: INK.footer },
    ...(notes ? [{ x: RIGHT_X - 24, y: BODY_TOP, w: 2, h: BODY_BOTTOM - BODY_TOP, fill: INK.divider }] : []),
  ];
  const body = notes ? [...tipsColumn(model, measure), ...marketColumn(model, measure)] : emptyBody(model, measure);
  return Object.freeze({
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT,
    background: INK.background,
    rects: Object.freeze(rects.map((r) => Object.freeze(r))),
    texts: Object.freeze([...header(measure), ...body, ...footer(model, measure)]),
  });
}

/** The slice of HTMLCanvasElement the painter needs (lets tests pass a fake). */
export interface ScreenCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): CanvasRenderingContext2D | null;
}

/** Browser adapter: paints the spec onto a canvas. Returns false when no 2D context exists. */
export function paintMarketScreen(canvas: ScreenCanvas, spec: MarketScreenSpec): boolean {
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.fillStyle = spec.background;
  ctx.fillRect(0, 0, spec.width, spec.height);
  for (const r of spec.rects) {
    ctx.fillStyle = r.fill;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  for (const t of spec.texts) {
    ctx.font = t.font;
    ctx.fillStyle = t.colour;
    ctx.fillText(t.text, t.x, t.y, t.maxWidth);
  }
  return true;
}
