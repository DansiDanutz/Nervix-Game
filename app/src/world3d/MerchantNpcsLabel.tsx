/**
 * Two-line canvas label over a merchant NPC (C8): the API name, then "AI representative",
 * on a parchment ribbon with an accent underline (P4).
 * Drawn as canvas text on a sprite, never as HTML, so a merchant name is never parsed as markup.
 */
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { MerchantNpc } from "../world/merchantNpcs";
import { npcLabelLines } from "../world/merchantNpcs";

const MAX_NAME = 28;
const CANVAS_W = 320;
const CANVAS_H = 104;
/** World width of the label (m); height follows the canvas aspect. */
const LABEL_W = 1.5;
const LABEL_H = LABEL_W * (CANVAS_H / CANVAS_W);
/** Label centre above the NPC's feet (m). */
export const NPC_LABEL_Y = 2.05;

const clip = (text: string) => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > MAX_NAME ? `${clean.slice(0, MAX_NAME - 1)}…` : clean;
};

const SERIF = "Georgia, 'Times New Roman', serif";
const RIBBON = Object.freeze({ top: 10, bottom: CANVAS_H - 10, notch: 14, light: "#f4e6c8", dark: "#e3cb9c", edge: "#b8893a" });

/** A parchment banner with swallowtail ends across the canvas. */
function ribbonPath(ctx: CanvasRenderingContext2D): void {
  const { top, bottom, notch } = RIBBON;
  const mid = (top + bottom) / 2;
  ctx.beginPath();
  ctx.moveTo(2, top);
  ctx.lineTo(CANVAS_W - 2, top);
  ctx.lineTo(CANVAS_W - 2 - notch, mid);
  ctx.lineTo(CANVAS_W - 2, bottom);
  ctx.lineTo(2, bottom);
  ctx.lineTo(2 + notch, mid);
  ctx.closePath();
}

function paintRibbon(ctx: CanvasRenderingContext2D, accent: string): void {
  const grad = ctx.createLinearGradient(0, RIBBON.top, 0, RIBBON.bottom);
  grad.addColorStop(0, RIBBON.light);
  grad.addColorStop(1, RIBBON.dark);
  ribbonPath(ctx);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = RIBBON.edge;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillRect(CANVAS_W / 2 - 70, 56, 140, 3);
}

function drawNpcLabel(npc: MerchantNpc): THREE.CanvasTexture | null {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const [name, role] = npcLabelLines(npc);
  paintRibbon(ctx, npc.accent);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#3b2414";
  ctx.font = `700 28px ${SERIF}`;
  ctx.fillText(clip(name), CANVAS_W / 2, 36, CANVAS_W - 70);
  ctx.fillStyle = "#6b4a2c";
  ctx.font = `italic 20px ${SERIF}`;
  ctx.fillText(role, CANVAS_W / 2, 76, CANVAS_W - 70);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function MerchantNpcLabel({ npc }: { readonly npc: MerchantNpc }) {
  const texture = useMemo(() => drawNpcLabel(npc), [npc]);
  const material = useMemo(
    () => (texture ? new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }) : null),
    [texture],
  );
  useEffect(() => () => {
    material?.dispose();
    texture?.dispose();
  }, [material, texture]);
  if (!material) return null;
  return <sprite name="merchant_npc_label" material={material} position={[0, NPC_LABEL_Y, 0]} scale={[LABEL_W, LABEL_H, 1]} raycast={() => null} />;
}
