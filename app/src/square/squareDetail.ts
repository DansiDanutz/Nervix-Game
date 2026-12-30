/**
 * Which version of the round square a device gets: "full", or "light" (smaller pictures and light,
 * fewer flowers and leaves, no surface relief). Decided from what the device can do, never from the
 * window's width: a phone showing the desktop site still reports touch, no mouse and its own GPU.
 *
 * No runtime imports: unit-tested with Node type stripping.
 */
import type { QualityOverride, QualityTier } from "../render/qualityTier";

export type Detail = "full" | "light";

export interface DeviceFacts {
  /** A mouse or trackpad is attached (`any-pointer: fine`). */
  finePointer: boolean;
  /** The main pointer is a finger (`pointer: coarse`). */
  coarsePrimary: boolean;
  touchPoints: number;
  /** navigator.deviceMemory in GB; undefined where the browser does not say (Safari, Firefox). */
  memoryGb?: number;
  /** Largest texture side the GPU takes; 0 when there is no GPU context at all. */
  maxTexture: number;
  /** The viewer's own choice in the graphics settings. */
  override: QualityOverride;
}

const FULL_PICTURE_PX = 4096;
/** Headroom over the largest picture: a GPU that stops at 4096 is an old or a very small one. */
const MIN_TEXTURE_PX = FULL_PICTURE_PX * 2;
const MIN_MEMORY_GB = 6;

/** Touch is the way in, whatever the page's width or user agent claims. */
export const isTouchDevice = (d: DeviceFacts): boolean => d.coarsePrimary || (d.touchPoints > 0 && !d.finePointer);

export function detailFor(d: DeviceFacts): Detail {
  if (d.maxTexture < MIN_TEXTURE_PX) return "light"; // it could not hold the full pictures
  if (d.override === "ultra" || d.override === "high") return "full";
  if (d.override === "medium" || d.override === "low") return "light";
  if (isTouchDevice(d)) return "light";
  return d.memoryGb !== undefined && d.memoryGb < MIN_MEMORY_GB ? "light" : "full";
}

/** Sections that load after the first picture follow the measured frame rate too. */
export const laterDetail = (first: Detail, tier: QualityTier): Detail => (tier === "medium" || tier === "low" ? "light" : first);

/** A touch device starts on the medium tier; the frame-rate probe may still lower it. */
export const firstTier = (d: DeviceFacts): QualityTier => (isTouchDevice(d) ? "medium" : "ultra");
