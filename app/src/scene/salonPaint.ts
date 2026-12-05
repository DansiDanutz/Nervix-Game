/**
 * Canvas painters for the salon's small details (salonDetailsModel.ts lays them out). Suits are
 * drawn as paths, not text glyphs, so they look the same whatever fonts the player's system has.
 */
import * as THREE from "three";
import { SIGN, type PlayingCard, type Suit } from "./salonDetailsModel";

const GOLD = "#d9b26a";
const GOLD_DEEP = "#9c7233";
const BURGUNDY = "#5a1420";
const BURGUNDY_DEEP = "#3a0c14";
const CARD_RED = "#b3202f";
const CARD_BLACK = "#1f1d1d";
const SERIF = "Georgia, 'Times New Roman', serif";

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return [c, c.getContext("2d")!];
}

function toTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function heartPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, flip: 1 | -1) {
  const y = (v: number) => cy + flip * v * s;
  ctx.moveTo(cx, y(0.38));
  ctx.bezierCurveTo(cx - 0.6 * s, y(-0.02), cx - 0.32 * s, y(-0.52), cx, y(-0.2));
  ctx.bezierCurveTo(cx + 0.32 * s, y(-0.52), cx + 0.6 * s, y(-0.02), cx, y(0.38));
}

/** One suit symbol, `s` tall, centred on (cx, cy). */
export function drawSuit(ctx: CanvasRenderingContext2D, suit: Suit, cx: number, cy: number, s: number, colour: string) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  if (suit === "heart") heartPath(ctx, cx, cy, s, 1);
  if (suit === "spade") {
    heartPath(ctx, cx, cy - 0.08 * s, s, -1);
    ctx.moveTo(cx, cy + 0.12 * s);
    ctx.lineTo(cx + 0.18 * s, cy + 0.5 * s);
    ctx.lineTo(cx - 0.18 * s, cy + 0.5 * s);
  }
  if (suit === "diamond") {
    ctx.moveTo(cx, cy - 0.5 * s);
    ctx.lineTo(cx + 0.36 * s, cy);
    ctx.lineTo(cx, cy + 0.5 * s);
    ctx.lineTo(cx - 0.36 * s, cy);
  }
  if (suit === "club") {
    for (const [dx, dy] of [[0, -0.22], [-0.22, 0.06], [0.22, 0.06]]) {
      ctx.moveTo(cx + dx * s + 0.19 * s, cy + dy * s);
      ctx.arc(cx + dx * s, cy + dy * s, 0.19 * s, 0, Math.PI * 2);
    }
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + 0.16 * s, cy + 0.5 * s);
    ctx.lineTo(cx - 0.16 * s, cy + 0.5 * s);
  }
  ctx.closePath();
  ctx.fill();
}

const suitColour = (suit: Suit) => (suit === "heart" || suit === "diamond" ? CARD_RED : CARD_BLACK);

/** A face-up playing card: rank and small suit in two corners, a large suit in the middle. */
export function cardTexture(card: PlayingCard): THREE.CanvasTexture {
  const [c, ctx] = canvas(140, 200);
  ctx.fillStyle = "#fbf8f1";
  ctx.beginPath();
  ctx.roundRect(2, 2, 136, 196, 14);
  ctx.fill();
  ctx.strokeStyle = "#cbbd9f";
  ctx.lineWidth = 3;
  ctx.stroke();
  const colour = suitColour(card.suit);
  ctx.fillStyle = colour;
  ctx.font = `bold 34px ${SERIF}`;
  ctx.textAlign = "center";
  ctx.fillText(card.rank, 26, 40);
  drawSuit(ctx, card.suit, 26, 64, 26, colour);
  ctx.save();
  ctx.translate(140, 200);
  ctx.rotate(Math.PI);
  ctx.fillStyle = colour;
  ctx.fillText(card.rank, 26, 40);
  drawSuit(ctx, card.suit, 26, 64, 26, colour);
  ctx.restore();
  drawSuit(ctx, card.suit, 70, 104, 78, colour);
  return toTexture(c);
}

/** The merchant-house sign: the house name in gold serif on burgundy, between two gold spades. */
export function signTexture(text: string): THREE.CanvasTexture {
  const w = 1024;
  const h = Math.round((w * SIGN.height) / SIGN.width);
  const [c, ctx] = canvas(w, h);
  const ground = ctx.createLinearGradient(0, 0, 0, h);
  ground.addColorStop(0, BURGUNDY);
  ground.addColorStop(1, BURGUNDY_DEEP);
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, w - 48, h - 48);
  drawSuit(ctx, "spade", 80, h / 2, h * 0.42, GOLD);
  drawSuit(ctx, "spade", w - 80, h / 2, h * 0.42, GOLD);
  const maxWidth = w - 260;
  let size = Math.round(h * 0.52);
  ctx.font = `bold ${size}px ${SERIF}`;
  while (ctx.measureText(text).width > maxWidth && size > 18) {
    size -= 2;
    ctx.font = `bold ${size}px ${SERIF}`;
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = BURGUNDY_DEEP;
  ctx.fillText(text, w / 2 + 3, h / 2 + 4);
  ctx.fillStyle = GOLD;
  ctx.fillText(text, w / 2, h / 2);
  return toTexture(c);
}

/**
 * A velvet crest banner with a pointed foot: a gold ring holding the four suits around a spade.
 * Outside the banner shape the texture is clear, so the material cuts it out (alphaTest).
 */
export function crestTexture(width: number, height: number): THREE.CanvasTexture {
  const w = 512;
  const h = Math.round((w * height) / width);
  const [c, ctx] = canvas(w, h);
  const foot = h * 0.86;
  const shape = (inset: number) => {
    ctx.beginPath();
    ctx.moveTo(inset, inset);
    ctx.lineTo(w - inset, inset);
    ctx.lineTo(w - inset, foot - inset * 0.4);
    ctx.lineTo(w / 2, h - inset * 1.6);
    ctx.lineTo(inset, foot - inset * 0.4);
    ctx.closePath();
  };
  const velvet = ctx.createLinearGradient(0, 0, w, 0);
  velvet.addColorStop(0, BURGUNDY_DEEP);
  velvet.addColorStop(0.5, "#6e1a26");
  velvet.addColorStop(1, BURGUNDY_DEEP);
  shape(4);
  ctx.fillStyle = velvet;
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = GOLD;
  ctx.stroke();
  shape(30);
  ctx.lineWidth = 3;
  ctx.strokeStyle = GOLD_DEEP;
  ctx.stroke();
  const cx = w / 2;
  const cy = h * 0.42;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.3, 0, Math.PI * 2);
  ctx.lineWidth = 8;
  ctx.strokeStyle = GOLD;
  ctx.stroke();
  drawSuit(ctx, "spade", cx, cy, w * 0.26, GOLD);
  const r = w * 0.3;
  const small = w * 0.1;
  for (const [suit, angle] of [["heart", Math.PI], ["diamond", 0], ["club", Math.PI / 2], ["spade", -Math.PI / 2]] as const) {
    const sx = cx + r * Math.cos(angle);
    const sy = cy + r * Math.sin(angle);
    ctx.beginPath();
    ctx.arc(sx, sy, small * 0.75, 0, Math.PI * 2);
    ctx.fillStyle = BURGUNDY_DEEP;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = GOLD;
    ctx.stroke();
    drawSuit(ctx, suit, sx, sy, small, GOLD);
  }
  ctx.fillStyle = GOLD;
  ctx.font = `bold ${Math.round(w * 0.075)}px ${SERIF}`;
  ctx.textAlign = "center";
  ctx.fillText("MMXXVI", cx, h * 0.76);
  return toTexture(c);
}

/** The dealer button's face: a black D on white. */
export function dealerFaceTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  ctx.fillStyle = "#f7f3ea";
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = CARD_BLACK;
  ctx.font = `bold 40px ${SERIF}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("D", 32, 34);
  return toTexture(c);
}
