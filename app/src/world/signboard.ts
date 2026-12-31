/**
 * B4 signboard: a merchant record (from GET /world/houses) becomes a paint
 * spec for the K2 sign surface. Identity is runtime data, never baked into the
 * GLB. Pure and frozen; no runtime imports, so it is unit-tested with Node type
 * stripping. paintSignboard() is the only browser-facing part and needs just a
 * canvas with a 2D context.
 */

export interface SignRecord {
  readonly merchantName: string;
  readonly accent: string;
  /** NervixPay confirmed the account. A seeded or admin-set merchant gets no check mark. */
  readonly nervixpayConfirmed?: boolean;
}

export interface SignOptions {
  /** anchors.sign.size from the K2 manifest, in metres [width, height]. */
  readonly size?: readonly [number, number] | readonly number[];
}

export interface SignSeal {
  readonly label: "confirmed";
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly fill: string;
  readonly mark: string;
}

export interface SignboardSpec {
  readonly width: number;
  readonly height: number;
  readonly background: string;
  readonly border: string;
  readonly text: {
    readonly value: string;
    readonly colour: string;
    readonly font: string;
    readonly size: number;
    readonly x: number;
    readonly y: number;
    readonly maxWidth: number;
  };
  readonly seal: SignSeal | null;
}

/** Same value as DEFAULT_ACCENT in net/api/world.ts (a test keeps them equal). */
export const SIGN_DEFAULT_ACCENT = "#e8dcc0";
export const FALLBACK_SIGN_NAME = "Merchant";
export const SIGN_MAX_CHARS = 28;

const CANVAS_WIDTH = 512;
const DEFAULT_ASPECT = 0.3;
const MIN_HEIGHT = 64;
const PADDING_RATIO = 0.06;
const MAX_FONT_RATIO = 0.46;
const MIN_FONT_RATIO = 0.24;
const SHORT_NAME = 10;
const LIGHT_INK = "#f6efe0";
const DARK_INK = "#1d1a16";
const SEAL_FILL = "#d4af37";
const BORDER = "#3a2a1c";
const FONT_FAMILY = "Georgia, 'Times New Roman', serif";
const LUMINANCE_SPLIT = 0.45;
const HEX = /^#[0-9a-fA-F]{6}$/;
// Control characters, bidi embeddings/overrides/isolates, zero-width marks and the BOM.
const UNSAFE = /[\u0000-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/g;

/** Text safe to draw: NFC, no control/bidi/zero-width characters, single spaces. */
export function safeSignText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.normalize("NFC").replace(UNSAFE, " ").replace(/\s+/g, " ").trim();
}

/** Truncates by code point so a surrogate pair is never split; the result has at most `max` code points. */
function truncate(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

const safeAccent = (accent: unknown) => (typeof accent === "string" && HEX.test(accent) ? accent.toLowerCase() : SIGN_DEFAULT_ACCENT);

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function canvasHeight(size: SignOptions["size"]): number {
  const [w, h] = size ?? [];
  const aspect = typeof w === "number" && typeof h === "number" && w > 0 && h > 0 ? Math.min(h / w, 1) : DEFAULT_ASPECT;
  return Math.max(MIN_HEIGHT, Math.round(CANVAS_WIDTH * aspect));
}

function fontSize(height: number, chars: number): number {
  const max = height * MAX_FONT_RATIO;
  const min = height * MIN_FONT_RATIO;
  if (chars <= SHORT_NAME) return Math.round(max);
  const t = Math.min(1, (chars - SHORT_NAME) / (SIGN_MAX_CHARS - SHORT_NAME));
  return Math.round(max - (max - min) * t);
}

function seal(width: number, height: number, pad: number): SignSeal {
  const radius = Math.round(height * 0.22);
  return Object.freeze({ label: "confirmed", x: width - pad - radius, y: Math.round(height / 2), radius, fill: SEAL_FILL, mark: "✓" });
}

/** The paint spec for one merchant sign. The input is never mutated. */
export function signboardSpec(record: SignRecord, options: SignOptions = {}): SignboardSpec {
  const width = CANVAS_WIDTH;
  const height = canvasHeight(options.size);
  const pad = Math.round(width * PADDING_RATIO);
  const background = safeAccent(record.accent);
  const value = truncate(safeSignText(record.merchantName) || FALLBACK_SIGN_NAME, SIGN_MAX_CHARS);
  const size = fontSize(height, Array.from(value).length);
  const badge = record.nervixpayConfirmed === true ? seal(width, height, pad) : null;
  const reserved = badge ? badge.radius * 2 + pad : 0;
  const text = Object.freeze({
    value,
    colour: luminance(background) > LUMINANCE_SPLIT ? DARK_INK : LIGHT_INK,
    font: `600 ${size}px ${FONT_FAMILY}`,
    size,
    x: Math.round((width - reserved) / 2),
    y: Math.round(height / 2),
    maxWidth: width - pad * 2 - reserved,
  });
  return Object.freeze({ width, height, background, border: BORDER, text, seal: badge });
}

/** The slice of HTMLCanvasElement the painter needs (lets tests pass a fake). */
export interface SignCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): CanvasRenderingContext2D | null;
}

function paintSeal(ctx: CanvasRenderingContext2D, s: SignSeal, ink: string): void {
  ctx.beginPath();
  ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
  ctx.fillStyle = s.fill;
  ctx.fill();
  ctx.fillStyle = ink;
  ctx.font = `700 ${Math.round(s.radius * 1.2)}px ${FONT_FAMILY}`;
  ctx.fillText(s.mark, s.x, s.y);
}

/** Browser adapter: paints the spec onto a canvas. Returns false when no 2D context exists. */
export function paintSignboard(canvas: SignCanvas, spec: SignboardSpec): boolean {
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const edge = Math.max(2, Math.round(spec.height * 0.05));
  ctx.fillStyle = spec.border;
  ctx.fillRect(0, 0, spec.width, spec.height);
  ctx.fillStyle = spec.background;
  ctx.fillRect(edge, edge, spec.width - edge * 2, spec.height - edge * 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = spec.text.colour;
  ctx.font = spec.text.font;
  ctx.fillText(spec.text.value, spec.text.x, spec.text.y, spec.text.maxWidth);
  if (spec.seal) paintSeal(ctx, spec.seal, DARK_INK);
  return true;
}

/* ---------------------------------------------------------------------------
 * P2 carved bracket signboard: a wood-grain board with a gilt border, a serif
 * name and an emblem glyph for the shop's category. Doors carry no category,
 * so it is inferred from the name; unknown names get the general emblem.
 * ------------------------------------------------------------------------- */

export const SHOP_CATEGORIES = Object.freeze(["books", "drink", "food", "flowers", "builder", "cards", "maps", "music", "art", "jewels", "general"] as const);
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

/** One monochrome glyph per category; all have text presentation in common serif/system fonts. */
export const SHOP_GLYPHS: Readonly<Record<ShopCategory, string>> = Object.freeze({
  books: "❦",
  drink: "☕",
  food: "♨",
  flowers: "✿",
  builder: "⚒",
  cards: "♠",
  maps: "✧",
  music: "♪",
  art: "✎",
  jewels: "◆",
  general: "✶",
});

const CATEGORY_KEYWORDS: ReadonlyArray<readonly [ShopCategory, RegExp]> = Object.freeze([
  ["books", /\b(book|books|library|scroll|press|tome)/i],
  ["drink", /\b(tea|coffee|cafe|café|kettle|brew|tavern|wine|bar)\b/i],
  ["food", /\b(bakery|bread|kitchen|food|grill|spice|deli)/i],
  ["flowers", /\b(flower|florist|garden|bloom|rose)/i],
  ["builder", /\b(build|builder|forge|smith|workshop|hammer|tools?)\b/i],
  ["cards", /\b(poker|cards?|casino|game|games|gg)\b/i],
  ["maps", /\b(map|maps|atlas|chart|travel|voyage)\b/i],
  ["music", /\b(music|song|records?|guitar|piano)\b/i],
  ["art", /\b(art|studio|gallery|paint|print)/i],
  ["jewels", /\b(jewel|gem|gold|silver|ring)/i],
] as const);

export function shopCategory(name: unknown): ShopCategory {
  const text = safeSignText(name);
  const hit = CATEGORY_KEYWORDS.find(([, re]) => re.test(text));
  return hit ? hit[0] : "general";
}

export const CARVED_GILT = "#c9a04a";
const CARVED_WIDTH = 512;
const CARVED_HEIGHT = 160;
const CARVED_BORDER = 10;
const CARVED_INK = "#f3e3bf";
const CARVED_SHADOW = "#2a170a";
const CARVED_WOOD = Object.freeze(["#7a4a26", "#5c3519", "#6e4020"] as const);
const CARVED_MAX_FONT = 54;
const CARVED_MIN_FONT = 30;

export interface CarvedSignInput {
  readonly label: unknown;
  readonly accent: unknown;
}

export interface CarvedSignSpec {
  readonly width: number;
  readonly height: number;
  readonly accent: string;
  readonly wood: readonly string[];
  readonly border: { readonly colour: string; readonly width: number };
  readonly emblem: { readonly glyph: string; readonly x: number; readonly y: number; readonly size: number };
  readonly text: { readonly value: string; readonly colour: string; readonly shadow: string; readonly font: string; readonly size: number; readonly x: number; readonly y: number; readonly maxWidth: number };
}

/** Stable cache key for one carved texture (label and accent). */
export function carvedSignKey(input: CarvedSignInput): string {
  return `${safeSignText(input.label) || FALLBACK_SIGN_NAME}|${safeAccent(input.accent)}`;
}

function carvedFontSize(chars: number): number {
  if (chars <= SHORT_NAME) return CARVED_MAX_FONT;
  const t = Math.min(1, (chars - SHORT_NAME) / (SIGN_MAX_CHARS - SHORT_NAME));
  return Math.round(CARVED_MAX_FONT - (CARVED_MAX_FONT - CARVED_MIN_FONT) * t);
}

/** The paint spec for one carved bracket sign. Pure; the input is never mutated. */
export function carvedSignSpec(input: CarvedSignInput): CarvedSignSpec {
  const value = truncate(safeSignText(input.label) || FALLBACK_SIGN_NAME, SIGN_MAX_CHARS);
  const size = carvedFontSize(Array.from(value).length);
  const emblemSize = Math.round(CARVED_HEIGHT * 0.42);
  const emblemX = CARVED_BORDER * 2 + Math.round(emblemSize * 0.7);
  const textLeft = emblemX + Math.round(emblemSize * 0.7);
  const textRight = CARVED_WIDTH - CARVED_BORDER * 3;
  return Object.freeze({
    width: CARVED_WIDTH,
    height: CARVED_HEIGHT,
    accent: safeAccent(input.accent),
    wood: CARVED_WOOD,
    border: Object.freeze({ colour: CARVED_GILT, width: CARVED_BORDER }),
    emblem: Object.freeze({ glyph: SHOP_GLYPHS[shopCategory(input.label)], x: emblemX, y: CARVED_HEIGHT / 2, size: emblemSize }),
    text: Object.freeze({
      value,
      colour: CARVED_INK,
      shadow: CARVED_SHADOW,
      font: `700 ${size}px ${FONT_FAMILY}`,
      size,
      x: Math.round((textLeft + textRight) / 2),
      y: Math.round(CARVED_HEIGHT / 2 + size * 0.05),
      maxWidth: textRight - textLeft,
    }),
  });
}

function paintWood(ctx: CanvasRenderingContext2D, spec: CarvedSignSpec): void {
  const grad = ctx.createLinearGradient(0, 0, 0, spec.height);
  spec.wood.forEach((c, i) => grad.addColorStop(i / (spec.wood.length - 1), c));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, spec.width, spec.height);
  ctx.strokeStyle = "rgba(30, 14, 4, 0.22)";
  ctx.lineWidth = 2;
  for (let y = 14; y < spec.height; y += 17) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(spec.width * 0.3, y + 5, spec.width * 0.6, y - 5, spec.width, y + 2);
    ctx.stroke();
  }
}

function paintGiltBorder(ctx: CanvasRenderingContext2D, spec: CarvedSignSpec): void {
  const { width: w, colour } = spec.border;
  ctx.strokeStyle = colour;
  ctx.lineWidth = w * 0.6;
  ctx.strokeRect(w * 0.6, w * 0.6, spec.width - w * 1.2, spec.height - w * 1.2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = spec.accent;
  ctx.strokeRect(w * 1.6, w * 1.6, spec.width - w * 3.2, spec.height - w * 3.2);
}

function paintCarvedText(ctx: CanvasRenderingContext2D, spec: CarvedSignSpec): void {
  const { emblem, text } = spec;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${emblem.size}px ${FONT_FAMILY}`;
  ctx.fillStyle = CARVED_GILT;
  ctx.fillText(emblem.glyph, emblem.x, emblem.y);
  ctx.font = text.font;
  ctx.fillStyle = text.shadow;
  ctx.fillText(text.value, text.x + 2, text.y + 3, text.maxWidth);
  ctx.fillStyle = text.colour;
  ctx.fillText(text.value, text.x, text.y, text.maxWidth);
}

/** Browser adapter for the carved sign. Returns false when no 2D context exists. */
export function paintCarvedSignboard(canvas: SignCanvas, spec: CarvedSignSpec): boolean {
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  paintWood(ctx, spec);
  paintGiltBorder(ctx, spec);
  paintCarvedText(ctx, spec);
  return true;
}
