/**
 * Deterministic procedural CanvasTextures for the A07 Mediterranean cafe interior.
 * Built once on first use and shared across every house room (zero network fetches, zero GLB bloat,
 * compatible with both WebGPU and WebGL renderers).
 */
import * as THREE from "three";
import { speckleSequence } from "./floorTile";
import { A07_PALETTE } from "./interiorDressingModel";

export interface InteriorTextureSet {
  readonly wallStone: THREE.CanvasTexture | null;
  readonly walnutWood: THREE.CanvasTexture | null;
  readonly windowVista: THREE.CanvasTexture | null;
  readonly rugWeave: THREE.CanvasTexture | null;
  readonly bannerLeaf: THREE.CanvasTexture | null;
  readonly foliageSprig: THREE.CanvasTexture | null;
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  return ctx ? { canvas, ctx } : null;
}

function finishTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  wrap: THREE.Wrapping = THREE.RepeatWrapping,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  return tex;
}

/** Warm honey Mediterranean sandstone ashlar blocks with subtle hand-dressed bevels and grain. */
function makeWallStoneTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(512, 512);
  if (!c) return null;
  const { canvas, ctx } = c;
  ctx.fillStyle = A07_PALETTE.sandstoneMortar;
  ctx.fillRect(0, 0, 512, 512);
  const rows = 8;
  const rowH = 512 / rows;
  const tones = ["#e2c498", "#d7b485", "#e7cca2", "#cfab7c", "#dcc094", "#e0be8f"];
  const rng = speckleSequence(701, 2400);
  let ri = 0;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const cols = r % 2 === 0 ? 4 : 5;
    const offset = r % 2 === 0 ? 0 : -44;
    const colW = 512 / cols;
    for (let col = 0; col <= cols; col++) {
      const x = offset + col * colW;
      const bw = colW - 5;
      const bh = rowH - 5;
      const tone = tones[Math.floor(rng[ri++ % rng.length] * tones.length)];
      ctx.fillStyle = tone;
      ctx.fillRect(x + 2.5, y + 2.5, bw, bh);
      // Warm sunlit top highlight + soft shaded bottom bevel per block
      ctx.fillStyle = "rgba(255, 244, 220, 0.24)";
      ctx.fillRect(x + 3, y + 3, bw - 1, 5);
      ctx.fillStyle = "rgba(92, 62, 36, 0.16)";
      ctx.fillRect(x + 3, y + bh - 3, bw - 1, 5);
      for (let s = 0; s < 22; s++) {
        const sx = x + 4 + rng[ri++ % rng.length] * Math.max(4, bw - 8);
        const sy = y + 4 + rng[ri++ % rng.length] * Math.max(4, bh - 8);
        ctx.fillStyle = rng[ri++ % rng.length] < 0.5 ? "rgba(85,56,30,0.08)" : "rgba(255,244,224,0.09)";
        ctx.fillRect(sx, sy, 6, 4);
      }
    }
  }
  return finishTexture(canvas, 3.2, 1.4);
}

/** Rich warm carved walnut wood grain for ceiling beams, corbels, tables, and counter. */
function makeWalnutTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const { canvas, ctx } = c;
  ctx.fillStyle = A07_PALETTE.walnut;
  ctx.fillRect(0, 0, 256, 256);
  const rng = speckleSequence(913, 600);
  for (let i = 0; i < 64; i++) {
    const y = (i / 64) * 256;
    const h = 2 + rng[i] * 5;
    ctx.fillStyle = i % 3 === 0 ? "rgba(38, 19, 9, 0.28)" : "rgba(148, 94, 52, 0.18)";
    ctx.fillRect(0, y, 256, h);
  }
  for (let i = 0; i < 18; i++) {
    const y = rng[100 + i] * 256;
    ctx.strokeStyle = "rgba(30, 14, 6, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + (rng[150 + i] - 0.5) * 14, 170, y - (rng[200 + i] - 0.5) * 14, 256, y);
    ctx.stroke();
  }
  return finishTexture(canvas, 2, 1);
}

/** Sunlit Mediterranean city vista seen through the grand arched left window (A07). */
function makeWindowVistaTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(512, 512);
  if (!c) return null;
  const { canvas, ctx } = c;
  // Golden-hour Mediterranean sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, 340);
  sky.addColorStop(0, "#6fa8e2");
  sky.addColorStop(0.48, "#b7d4ee");
  sky.addColorStop(0.78, "#f8d8b0");
  sky.addColorStop(1, "#ffcb94");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 512);

  // Soft golden sunlit clouds
  const drawCloud = (cx: number, cy: number, rx: number, ry: number) => {
    ctx.fillStyle = "rgba(255, 246, 232, 0.88)";
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 224, 196, 0.45)";
    ctx.beginPath();
    ctx.ellipse(cx + rx * 0.2, cy + ry * 0.35, rx * 0.85, ry * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  drawCloud(115, 115, 72, 26);
  drawCloud(175, 108, 56, 22);
  drawCloud(365, 92, 68, 22);

  // Distant sunlit aqueduct arches
  ctx.fillStyle = "#e4be96";
  ctx.fillRect(20, 230, 310, 88);
  ctx.fillStyle = "#c8a79a";
  for (let i = 0; i < 6; i++) {
    const ax = 42 + i * 48;
    ctx.beginPath();
    ctx.arc(ax, 272, 15, Math.PI, 0);
    ctx.lineTo(ax + 15, 318);
    ctx.lineTo(ax - 15, 318);
    ctx.closePath();
    ctx.fill();
  }

  // Sunlit Mediterranean rotunda dome & cypresses on right hill
  ctx.fillStyle = "#eed0a6";
  ctx.fillRect(365, 178, 92, 128);
  ctx.fillStyle = "#c85b42";
  ctx.beginPath();
  ctx.arc(411, 178, 44, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = "#f0c258";
  ctx.beginPath();
  ctx.arc(411, 129, 7, 0, Math.PI * 2);
  ctx.fill();
  for (const [cx, cy, ch] of [[285, 250, 74], [326, 238, 86], [472, 245, 78]] as const) {
    ctx.fillStyle = "#48683c";
    ctx.beginPath();
    ctx.ellipse(cx, cy, 11, ch * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sunlit terracotta barrel-tile roof right outside the window
  ctx.fillStyle = "#d96c3e";
  ctx.beginPath();
  ctx.moveTo(180, 340);
  ctx.lineTo(512, 268);
  ctx.lineTo(512, 368);
  ctx.lineTo(180, 378);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#f2a06c";
  ctx.lineWidth = 4;
  for (let i = 0; i < 16; i++) {
    const x = 192 + i * 21;
    ctx.beginPath();
    ctx.moveTo(x, 344 - i * 4.2);
    ctx.lineTo(x + 8, 374);
    ctx.stroke();
  }

  // Lush olive foliage & sunlit courtyard below
  ctx.fillStyle = "#6c8a48";
  for (const [ox, oy, or] of [[70, 395, 74], [150, 412, 68], [260, 428, 72], [380, 422, 76], [475, 410, 62]] as const) {
    ctx.beginPath();
    ctx.arc(ox, oy, or, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#92aa60";
    ctx.beginPath();
    ctx.arc(ox - 12, oy - 16, or * 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#6c8a48";
  }

  // Sunlit olive branch silhouetted at upper-left arch corner (A07 signature detail)
  ctx.strokeStyle = "#4c351e";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 60);
  ctx.quadraticCurveTo(95, 80, 185, 165);
  ctx.stroke();
  for (let i = 0; i < 18; i++) {
    const t = i / 17;
    const bx = t * 180;
    const by = 60 + t * t * 105 + Math.sin(i * 1.9) * 18;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate((i % 2 ? 0.65 : -0.65) + t * 0.5);
    ctx.fillStyle = i % 3 === 0 ? "#8da858" : "#56743c";
    ctx.beginPath();
    ctx.ellipse(0, 0, 15, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return finishTexture(canvas, 1, 1, THREE.ClampToEdgeWrapping);
}

/** Woven Mediterranean teal & gold geometric runner rug (A07 foreground centerpiece). */
function makeRugWeaveTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(512, 256);
  if (!c) return null;
  const { canvas, ctx } = c;
  ctx.fillStyle = A07_PALETTE.tealFabric;
  ctx.fillRect(0, 0, 512, 256);
  // Subtle woven linen warp/weft grain
  const rng = speckleSequence(331, 900);
  for (let y = 0; y < 256; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? "rgba(255, 240, 210, 0.06)" : "rgba(18, 48, 52, 0.09)";
    ctx.fillRect(0, y, 512, 2);
  }
  for (let i = 0; i < 240; i++) {
    ctx.fillStyle = rng[i * 3] < 0.5 ? "rgba(255,235,200,0.06)" : "rgba(16,42,46,0.08)";
    ctx.fillRect(rng[i * 3 + 1] * 504, rng[i * 3 + 2] * 250, 8, 3);
  }
  // Ornate gold double border & geometric diamond meander
  ctx.strokeStyle = A07_PALETTE.goldTrim;
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, 484, 228);
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, 440, 184);
  ctx.fillStyle = A07_PALETTE.goldTrim;
  for (let x = 28; x <= 484; x += 24) {
    for (const y of [25, 231]) {
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 7, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 7, y);
      ctx.closePath();
      ctx.fill();
    }
  }
  for (let y = 44; y <= 212; y += 24) {
    for (const x of [25, 487]) {
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 6, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 6, y);
      ctx.closePath();
      ctx.fill();
    }
  }
  // Subtle central botanical medallion
  ctx.strokeStyle = "rgba(232, 190, 92, 0.35)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(256, 128, 96, 46, 0, 0, Math.PI * 2);
  ctx.stroke();
  return finishTexture(canvas, 1, 1, THREE.ClampToEdgeWrapping);
}

/** Teal wall banner with gold olive-leaf emblem & gold trim border (A07 center arch). */
function makeBannerLeafTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 384);
  if (!c) return null;
  const { canvas, ctx } = c;
  ctx.fillStyle = A07_PALETTE.tealFabric;
  ctx.fillRect(0, 0, 256, 384);
  ctx.strokeStyle = A07_PALETTE.goldTrim;
  ctx.lineWidth = 10;
  ctx.strokeRect(16, 16, 224, 352);
  // Gold olive sprig stem & 7 leaves
  ctx.strokeStyle = A07_PALETTE.goldTrim;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(128, 305);
  ctx.quadraticCurveTo(124, 195, 134, 85);
  ctx.stroke();
  ctx.fillStyle = A07_PALETTE.goldTrim;
  const leaves: readonly [number, number, number][] = [
    [134, 82, 0.1], [102, 132, -0.75], [156, 138, 0.72],
    [98, 192, -0.78], [158, 198, 0.78], [102, 250, -0.75], [155, 254, 0.75],
  ];
  for (const [lx, ly, rot] of leaves) {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return finishTexture(canvas, 1, 1, THREE.ClampToEdgeWrapping);
}

/** Crisp alpha-cutout olive/ivy foliage cluster for indoor amphorae and trailing alcove vines. */
function makeFoliageSprigTexture(): THREE.CanvasTexture | null {
  const c = makeCanvas(256, 256);
  if (!c) return null;
  const { canvas, ctx } = c;
  ctx.clearRect(0, 0, 256, 256);
  // Woody stem fanning into 3 branches
  ctx.strokeStyle = "#4d3822";
  ctx.lineWidth = 5;
  for (const [x1, y1, cx, cy] of [[70, 56, 108, 150], [128, 36, 128, 140], [190, 62, 148, 152]] as const) {
    ctx.beginPath();
    ctx.moveTo(128, 246);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();
  }
  const rng = speckleSequence(519, 260);
  for (let i = 0; i < 42; i++) {
    const t = 0.12 + rng[i * 4] * 0.82;
    const branch = i % 3;
    const bx = branch === 0 ? 128 - t * 62 : branch === 2 ? 128 + t * 64 : 128 + (rng[i * 4 + 1] - 0.5) * 32;
    const by = 236 - t * 196;
    const lx = bx + (rng[i * 4 + 1] - 0.5) * 44;
    const ly = by + (rng[i * 4 + 2] - 0.5) * 24;
    const rot = (rng[i * 4 + 3] - 0.5) * 2.4;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = i % 3 === 0 ? "#84a052" : i % 3 === 1 ? "#58783e" : "#405c2e";
    ctx.beginPath();
    ctx.ellipse(0, 0, 16, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(220, 232, 176, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-12, 0);
    ctx.lineTo(12, 0);
    ctx.stroke();
    ctx.restore();
  }
  return finishTexture(canvas, 1, 1, THREE.ClampToEdgeWrapping);
}

let cached: InteriorTextureSet | undefined;

/** Lazily builds and caches the shared Mediterranean interior textures once per session. */
export function sharedInteriorTextures(): InteriorTextureSet {
  if (cached) return cached;
  cached = Object.freeze({
    wallStone: makeWallStoneTexture(),
    walnutWood: makeWalnutTexture(),
    windowVista: makeWindowVistaTexture(),
    rugWeave: makeRugWeaveTexture(),
    bannerLeaf: makeBannerLeafTexture(),
    foliageSprig: makeFoliageSprigTexture(),
  });
  return cached;
}
