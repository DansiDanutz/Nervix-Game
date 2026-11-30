/**
 * P4: the hanging price tag over a displayed product: a cream card with a
 * punched hole and string, the listing name in serif, and a muted-red
 * "demo · display only" stamp (DISPLAY_LABEL, so the tag never reads as a
 * checkout). Canvas text, never HTML. Textures are cached per listing and name
 * and reference counted: a mounted tag acquires its texture and releases it on
 * unmount. The cache is bounded; when it is full the oldest texture no mounted
 * tag holds is disposed, never one still on screen (refCountedCache.ts).
 */
import * as THREE from "three";
import { safeSignText } from "../world/signboard";
import { DISPLAY_LABEL } from "../world/productSlotsKit";
import { refCountedCache } from "./refCountedCache";

const W = 384;
const H = 144;
/** World size of the tag sprite (m); height follows the canvas aspect. */
export const TAG_SIZE: readonly [number, number] = [0.3, 0.3 * (H / W)];
const MAX_NAME = 22;
const CACHE_LIMIT = 64;
const SERIF = "Georgia, 'Times New Roman', serif";
const CREAM = "#f6ecd6";
const EDGE = "#b8893a";
const INK = "#3b2414";
const STAMP = "#9a3b2e";


const clip = (text: string) => {
  const chars = Array.from(safeSignText(text) || "Product");
  return chars.length > MAX_NAME ? `${chars.slice(0, MAX_NAME - 1).join("")}…` : chars.join("");
};

function tagShape(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(34, 10);
  ctx.lineTo(W - 10, 10);
  ctx.lineTo(W - 10, H - 10);
  ctx.lineTo(34, H - 10);
  ctx.lineTo(8, H / 2);
  ctx.closePath();
}

function paintTag(ctx: CanvasRenderingContext2D, name: string): void {
  tagShape(ctx);
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = EDGE;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(34, H / 2, 7, 0, Math.PI * 2);
  ctx.fillStyle = "#7a5a3a";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = INK;
  ctx.font = `700 40px ${SERIF}`;
  ctx.fillText(clip(name), W / 2 + 18, 56, W - 90);
  ctx.strokeStyle = STAMP;
  ctx.lineWidth = 2;
  ctx.strokeRect(W / 2 + 18 - 120, 86, 240, 34);
  ctx.fillStyle = STAMP;
  ctx.font = `700 20px ${SERIF}`;
  ctx.fillText(DISPLAY_LABEL.toUpperCase(), W / 2 + 18, 104, 228);
}

/** A freshly painted tag texture showing `name`, or null without a 2D canvas. */
function paintedTexture(name: string): THREE.CanvasTexture | null {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paintTag(ctx, name);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Every miss goes through acquirePriceTag's explicit name; the key alone never paints a tag. */
const cache = refCountedCache<THREE.CanvasTexture>(CACHE_LIMIT, () => null, (t) => t.dispose());

/** The cache key of one listing's tag. */
export const priceTagKey = (listingId: string, name: string): string => `${listingId}|${name}`;

/**
 * The tag texture for one listing (`key` from priceTagKey, `name` the listing's display name), held
 * until releasePriceTag(key) (call it on unmount), or null without a 2D canvas.
 */
export function acquirePriceTag(key: string, name: string): THREE.CanvasTexture | null {
  return cache.acquire(key, () => paintedTexture(name));
}

/** Drops one hold on a tag texture; an unheld texture may be disposed once the cache is full. */
export function releasePriceTag(key: string): void {
  cache.release(key);
}
