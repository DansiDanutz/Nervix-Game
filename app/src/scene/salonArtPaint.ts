/**
 * Canvas painters for the salon's oil paintings and the roulette wheel's number ring
 * (salonArtModel.ts lays them out). Every painting is drawn once from a fixed seed, then given
 * brush strokes and a varnish glaze so it reads as oil on canvas rather than flat vector art.
 */
import * as THREE from "three";
import { drawSuit } from "./salonPaint";
import {
  ROULETTE,
  WHEEL_ORDER,
  numberColour,
  paintingPixels,
  pocketAngle,
  type Painting,
  type PaintingSubject,
} from "./salonArtModel";

const SERIF = "Georgia, 'Times New Roman', serif";
const GOLD = "#d9b26a";
type Ctx = CanvasRenderingContext2D;

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d", { willReadFrequently: true })!];
}

function toTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** mulberry32: the same brush strokes on every visit. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function verticalGradient(ctx: Ctx, y0: number, y1: number, stops: readonly [number, string][]) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [at, colour] of stops) g.addColorStop(at, colour);
  return g;
}

// ---- subjects -------------------------------------------------------------------------------

/** A fan of cards, a gold goblet and a stack of chips on red velvet, chiaroscuro on dark umber. */
function paintStillLife(ctx: Ctx, w: number, h: number) {
  const light = ctx.createRadialGradient(w * 0.35, h * 0.3, 0, w * 0.45, h * 0.45, h * 0.75);
  light.addColorStop(0, "#6a4a2c");
  light.addColorStop(1, "#1c120c");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, w, h);
  // Velvet cloth over the table edge, with soft folds.
  ctx.fillStyle = verticalGradient(ctx, h * 0.62, h, [[0, "#8e1d2a"], [1, "#3c0a12"]]);
  ctx.beginPath();
  ctx.moveTo(0, h * 0.64);
  ctx.bezierCurveTo(w * 0.3, h * 0.6, w * 0.6, h * 0.67, w, h * 0.62);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.fill();
  ctx.strokeStyle = "rgba(20,0,4,0.45)";
  ctx.lineWidth = w * 0.012;
  for (const x of [0.18, 0.46, 0.78]) {
    ctx.beginPath();
    ctx.moveTo(w * x, h * 0.66);
    ctx.quadraticCurveTo(w * (x + 0.05), h * 0.82, w * (x - 0.02), h);
    ctx.stroke();
  }
  paintGoblet(ctx, w * 0.7, h * 0.62, w * 0.2);
  paintCardFan(ctx, w * 0.36, h * 0.72, w * 0.17);
  paintChipStack(ctx, w * 0.78, h * 0.8, w * 0.09);
}

function paintGoblet(ctx: Ctx, cx: number, baseY: number, size: number) {
  const metal = ctx.createLinearGradient(cx - size / 2, 0, cx + size / 2, 0);
  metal.addColorStop(0, "#5e4115");
  metal.addColorStop(0.35, "#f3d48c");
  metal.addColorStop(1, "#6b4a18");
  ctx.fillStyle = metal;
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.5, baseY - size * 1.9);
  ctx.quadraticCurveTo(cx - size * 0.45, baseY - size * 1.05, cx - size * 0.06, baseY - size * 0.95);
  ctx.lineTo(cx - size * 0.05, baseY - size * 0.25);
  ctx.lineTo(cx - size * 0.35, baseY);
  ctx.lineTo(cx + size * 0.35, baseY);
  ctx.lineTo(cx + size * 0.05, baseY - size * 0.25);
  ctx.lineTo(cx + size * 0.06, baseY - size * 0.95);
  ctx.quadraticCurveTo(cx + size * 0.45, baseY - size * 1.05, cx + size * 0.5, baseY - size * 1.9);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#4a0d16";
  ctx.beginPath();
  ctx.ellipse(cx, baseY - size * 1.9, size * 0.5, size * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
}

function paintCardFan(ctx: Ctx, cx: number, cy: number, cardW: number) {
  const suits = ["spade", "heart", "diamond", "club", "spade"] as const;
  const cardH = cardW * 1.45;
  suits.forEach((suit, i) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((i - 2) * 0.2);
    ctx.fillStyle = "#efe6d2";
    ctx.strokeStyle = "#6d5a3d";
    ctx.lineWidth = cardW * 0.03;
    ctx.beginPath();
    ctx.roundRect(-cardW / 2, -cardH, cardW, cardH, cardW * 0.08);
    ctx.fill();
    ctx.stroke();
    const red = suit === "heart" || suit === "diamond";
    drawSuit(ctx, suit, 0, -cardH * 0.6, cardW * 0.45, red ? "#a3202c" : "#1f1b18");
    ctx.restore();
  });
}

function paintChipStack(ctx: Ctx, cx: number, baseY: number, r: number) {
  const colours = ["#a3202c", "#efe6d2", "#1f1b18", "#a3202c", "#2a5e38", "#efe6d2"];
  colours.forEach((colour, i) => {
    const y = baseY - i * r * 0.32;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.ellipse(cx, y, r, r * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = r * 0.06;
    ctx.stroke();
  });
}

/** Sailing ships at anchor under a dusk sky, a lighthouse on the mole, the sun on the water. */
function paintHarbour(ctx: Ctx, w: number, h: number, rnd: () => number) {
  const horizon = h * 0.58;
  ctx.fillStyle = verticalGradient(ctx, 0, horizon, [[0, "#3b3557"], [0.55, "#c9766a"], [1, "#f4c27f"]]);
  ctx.fillRect(0, 0, w, horizon);
  ctx.fillStyle = verticalGradient(ctx, horizon, h, [[0, "#d39a6e"], [0.4, "#4f5a72"], [1, "#1e2638"]]);
  ctx.fillRect(0, horizon, w, h - horizon);
  ctx.fillStyle = "rgba(255,226,160,0.9)";
  ctx.beginPath();
  ctx.arc(w * 0.62, horizon - h * 0.02, w * 0.07, Math.PI, 0);
  ctx.fill();
  for (let i = 0; i < 26; i += 1) {
    const y = horizon + (h - horizon) * (i / 26) ** 1.4;
    const half = w * (0.03 + i * 0.004) * (0.6 + rnd() * 0.8);
    ctx.fillStyle = `rgba(255,214,150,${0.5 - i * 0.017})`;
    ctx.fillRect(w * 0.62 - half, y, half * 2, h * 0.006);
  }
  // The mole and lighthouse on the left.
  ctx.fillStyle = "#2a2230";
  ctx.fillRect(0, horizon - h * 0.015, w * 0.42, h * 0.03);
  ctx.fillRect(w * 0.12, horizon - h * 0.2, w * 0.05, h * 0.19);
  ctx.fillStyle = "#ffe3a3";
  ctx.fillRect(w * 0.125, horizon - h * 0.225, w * 0.04, h * 0.03);
  paintShip(ctx, w * 0.36, horizon + h * 0.1, w * 0.3);
  paintShip(ctx, w * 0.82, horizon + h * 0.04, w * 0.17);
}

function paintShip(ctx: Ctx, cx: number, waterY: number, len: number) {
  ctx.fillStyle = "#231b22";
  ctx.beginPath();
  ctx.moveTo(cx - len / 2, waterY - len * 0.1);
  ctx.lineTo(cx + len / 2, waterY - len * 0.12);
  ctx.lineTo(cx + len * 0.38, waterY);
  ctx.lineTo(cx - len * 0.4, waterY);
  ctx.closePath();
  ctx.fill();
  for (const [dx, tall] of [[-0.2, 1.0], [0.1, 1.15], [0.32, 0.8]]) {
    const mx = cx + dx * len;
    ctx.fillRect(mx - len * 0.01, waterY - len * tall, len * 0.02, len * tall);
    ctx.fillStyle = "rgba(240,214,176,0.85)";
    for (const [y0, wide] of [[0.88, 0.16], [0.6, 0.2], [0.32, 0.22]]) {
      ctx.beginPath();
      ctx.moveTo(mx - wide * len * 0.5, waterY - len * tall * y0);
      ctx.quadraticCurveTo(mx + len * 0.04, waterY - len * tall * (y0 - 0.12), mx + wide * len * 0.5, waterY - len * tall * y0);
      ctx.lineTo(mx + wide * len * 0.45, waterY - len * tall * (y0 - 0.22));
      ctx.lineTo(mx - wide * len * 0.45, waterY - len * tall * (y0 - 0.22));
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "#231b22";
  }
}

// ---- oil finish -----------------------------------------------------------------------------

/** Short strokes that pick up the colour beneath them, then a warm varnish and darkened edges. */
function oilFinish(ctx: Ctx, w: number, h: number, rnd: () => number) {
  const image = ctx.getImageData(0, 0, w, h).data;
  const strokes = Math.round((w * h) / 90);
  ctx.lineCap = "round";
  for (let i = 0; i < strokes; i += 1) {
    const x = rnd() * w;
    const y = rnd() * h;
    const at = (Math.floor(y) * w + Math.floor(x)) * 4;
    const shade = 0.9 + rnd() * 0.2;
    ctx.strokeStyle = `rgba(${image[at] * shade},${image[at + 1] * shade},${image[at + 2] * shade},0.2)`;
    ctx.lineWidth = 1.5 + rnd() * 3;
    const angle = rnd() * Math.PI;
    const len = 3 + rnd() * 7;
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(angle) * len, y - Math.sin(angle) * len);
    ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(190,130,40,0.12)";
  ctx.fillRect(0, 0, w, h);
  const edge = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
  edge.addColorStop(0, "rgba(0,0,0,0)");
  edge.addColorStop(1, "rgba(20,10,0,0.5)");
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);
}

const SUBJECTS: Record<PaintingSubject, { seed: number; paint: (ctx: Ctx, w: number, h: number, rnd: () => number) => void }> = {
  stillLife: { seed: 11, paint: (ctx, w, h) => paintStillLife(ctx, w, h) },
  harbour: { seed: 23, paint: paintHarbour },
};

export function paintingTexture(p: Painting): THREE.CanvasTexture {
  const { w, h } = paintingPixels(p);
  const [c, ctx] = canvas(w, h);
  const subject = SUBJECTS[p.subject];
  const rnd = seeded(subject.seed);
  subject.paint(ctx, w, h, rnd);
  oilFinish(ctx, w, h, rnd);
  return toTexture(c);
}

// ---- roulette -------------------------------------------------------------------------------

const POCKET_FILL = Object.freeze({ green: "#1f6b3a", red: "#9e1b24", black: "#1d1a1a" });

/**
 * The number ring, painted top-down: canvas right is +x and canvas down is +z (the ring lies flat
 * with its texture's top toward -z), so pocket k at Blender angle a sits at canvas angle -a. The
 * canvas spans the ring's outer radius.
 */
export function numberRingTexture(): THREE.CanvasTexture {
  const size = 1024;
  const [c, ctx] = canvas(size, size);
  const mid = size / 2;
  const scale = mid / ROULETTE.numbersOuter;
  const rIn = ROULETTE.numbersInner * scale;
  const rOut = mid - 2;
  const half = Math.PI / WHEEL_ORDER.length;
  WHEEL_ORDER.forEach((n, k) => {
    const at = -pocketAngle(k);
    ctx.beginPath();
    ctx.arc(mid, mid, rOut, at - half, at + half);
    ctx.arc(mid, mid, rIn, at + half, at - half, true);
    ctx.closePath();
    ctx.fillStyle = POCKET_FILL[numberColour(n)];
    ctx.fill();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.save();
    ctx.translate(mid + Math.cos(at) * (rOut - 34), mid + Math.sin(at) * (rOut - 34));
    ctx.rotate(at + Math.PI / 2);
    ctx.fillStyle = "#f4ead6";
    ctx.font = `bold 34px ${SERIF}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(n), 0, 0);
    ctx.restore();
  });
  return toTexture(c);
}
