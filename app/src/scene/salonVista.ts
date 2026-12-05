/**
 * Paints the golden-hour city the salon's windows and gallery arches look out on (salonDressing.ts
 * lays it out). Canvas 2D only: one panorama texture shared by every opening.
 */
import * as THREE from "three";
import { VISTA, skyline, type SkylineShape } from "./salonDressing";

const SKY = Object.freeze([
  [0, "#c9845c"],
  [0.45, "#e2a06a"],
  [0.85, "#efbb7f"],
  [1, "#f6cf98"],
] as const);
const SUN_GLOW = Object.freeze({ x: 24.5, y: 6.8, radius: 7, colour: "255,244,214" });
const CLOUDS = Object.freeze([
  [4, 7.6, 3.2], [11, 8.6, 2.4], [21, 8.1, 3.6], [29, 7.2, 2.8], [33, 9.1, 2.0], [39, 7.9, 3.0], [45, 8.7, 2.2],
] as const);
const HILLS = Object.freeze({ colour: "#bd8063", rise: 0.55 });
const CITY_BELOW = Object.freeze({ top: "#94573f", bottom: "#6a3a2e", lights: "#ffd9a0" });
const BAND_COLOUR: Readonly<Record<number, string>> = Object.freeze({ 0: "#763c30", 1: "#9a6250" });
const CYPRESS_COLOUR = Object.freeze({ 0: "#3f4a2c", 1: "#6b6e4f" } as Record<number, string>);

function paintSky(ctx: CanvasRenderingContext2D, w: number, h: number, ppm: number, horizonPx: number) {
  const sky = ctx.createLinearGradient(0, 0, 0, horizonPx);
  for (const [stop, colour] of SKY) sky.addColorStop(stop, colour);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizonPx);
  const gx = SUN_GLOW.x * ppm;
  const gy = h - SUN_GLOW.y * ppm;
  const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, SUN_GLOW.radius * ppm);
  glow.addColorStop(0, `rgba(${SUN_GLOW.colour},0.35)`);
  glow.addColorStop(1, `rgba(${SUN_GLOW.colour},0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, horizonPx);
  ctx.fillStyle = "rgba(255,246,228,0.35)";
  for (const [x, y, len] of CLOUDS) {
    ctx.beginPath();
    ctx.ellipse(x * ppm, h - y * ppm, (len / 2) * ppm, 0.09 * ppm, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintHills(ctx: CanvasRenderingContext2D, w: number, ppm: number, horizonPx: number) {
  ctx.fillStyle = HILLS.colour;
  ctx.beginPath();
  ctx.moveTo(0, horizonPx);
  for (let x = 0; x <= w; x += ppm / 2) {
    const m = x / ppm;
    const rise = HILLS.rise * (0.55 + 0.25 * Math.sin(m * 0.42) + 0.2 * Math.sin(m * 1.1 + 1.3));
    ctx.lineTo(x, horizonPx - rise * ppm);
  }
  ctx.lineTo(w, horizonPx);
  ctx.closePath();
  ctx.fill();
}

function paintShape(ctx: CanvasRenderingContext2D, s: SkylineShape, ppm: number, horizonPx: number) {
  const x = s.x * ppm;
  const w = s.width * ppm;
  const top = horizonPx - s.height * ppm;
  ctx.fillStyle = s.kind === "cypress" ? CYPRESS_COLOUR[s.depth] : BAND_COLOUR[s.depth];
  ctx.beginPath();
  if (s.kind === "cypress") {
    ctx.ellipse(x + w / 2, horizonPx - (s.height * ppm) / 2, w / 2, (s.height * ppm) / 2, 0, 0, Math.PI * 2);
  } else if (s.kind === "dome") {
    const drum = top + w * 0.5;
    ctx.rect(x, drum, w, horizonPx - drum);
    ctx.moveTo(x, drum);
    ctx.ellipse(x + w / 2, drum, w / 2, w * 0.5, 0, Math.PI, 0);
    ctx.rect(x + w * 0.45, top - w * 0.12, w * 0.1, w * 0.14);
  } else if (s.kind === "tower") {
    const cap = top + w * 0.9;
    ctx.rect(x, cap, w, horizonPx - cap);
    ctx.moveTo(x - w * 0.08, cap);
    ctx.lineTo(x + w / 2, top);
    ctx.lineTo(x + w * 1.08, cap);
  } else {
    const eave = top + Math.min(w * 0.22, s.height * ppm * 0.45);
    ctx.rect(x, eave, w, horizonPx - eave);
    ctx.moveTo(x - w * 0.04, eave);
    ctx.lineTo(x + w / 2, top);
    ctx.lineTo(x + w * 1.04, eave);
  }
  ctx.fill();
}

function paintCityBelow(ctx: CanvasRenderingContext2D, w: number, h: number, ppm: number, horizonPx: number) {
  const mass = ctx.createLinearGradient(0, horizonPx, 0, h);
  mass.addColorStop(0, CITY_BELOW.top);
  mass.addColorStop(1, CITY_BELOW.bottom);
  ctx.fillStyle = mass;
  ctx.fillRect(0, horizonPx, w, h - horizonPx);
  // A scatter of lit windows: fixed positions from a simple hash, so it never changes between visits.
  ctx.fillStyle = CITY_BELOW.lights;
  for (let i = 0; i < 260; i += 1) {
    const u = ((i * 7919) % 997) / 997;
    const v = ((i * 104729) % 991) / 991;
    ctx.globalAlpha = 0.35 + 0.4 * (((i * 31) % 7) / 7);
    ctx.fillRect(u * w, horizonPx + (0.12 + v * 0.8) * (h - horizonPx), 0.05 * ppm, 0.07 * ppm);
  }
  ctx.globalAlpha = 1;
}

/** The panorama: sky, sun glow, hills, two bands of skyline on the horizon and the lower city below it. */
export function vistaTexture(): THREE.CanvasTexture {
  const ppm = VISTA.pixelsPerMetre;
  const w = Math.round(VISTA.wideMetres * ppm);
  const h = Math.round(VISTA.tallMetres * ppm);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const horizonPx = h - VISTA.horizonY * ppm;
  paintSky(ctx, w, h, ppm, horizonPx);
  paintHills(ctx, w, ppm, horizonPx);
  for (const s of skyline()) paintShape(ctx, s, ppm, horizonPx);
  paintCityBelow(ctx, w, h, ppm, horizonPx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}
