/**
 * Which figure a skinned avatar is drawing, and which clip leads its blend: the rules behind the
 * DEV hook window.__nervixAvatar (local player) that the avatar-look E2E reads.
 * No runtime imports: unit-tested with Node type stripping.
 */

export type AvatarLook = "pending" | "skinned" | "fallback";
export type KitStatus = "loading" | "ready" | "failed";

export interface AvatarLookInput {
  readonly kit: KitStatus;
  /** The error boundary caught a render or effect error from the skinned figure. */
  readonly boundaryFailed: boolean;
  /** The dressed skinned figure has mounted (its effects ran). */
  readonly mounted: boolean;
}

/** A failure anywhere means the fallback is on screen; otherwise skinned once mounted. */
export function avatarLook({ kit, boundaryFailed, mounted }: AvatarLookInput): AvatarLook {
  if (kit === "failed" || boundaryFailed) return "fallback";
  return kit === "ready" && mounted ? "skinned" : "pending";
}

export interface ClipWeight {
  readonly name: string;
  readonly weight: number;
}

/** Name of the heaviest clip with a positive weight (first wins a tie), or null. */
export function dominantClip(clips: readonly ClipWeight[]): string | null {
  let best: ClipWeight | null = null;
  for (const c of clips) {
    if (!(c.weight > 0)) continue;
    if (!best || c.weight > best.weight) best = c;
  }
  return best?.name ?? null;
}

export interface AvatarDebugView {
  readonly look: AvatarLook;
  readonly preset: string;
  readonly clip: string | null;
  /** The body drawn right now: "k1", or an AV2 hero id once its GLB has mounted. */
  readonly body: string;
}

export function avatarDebugView(look: AvatarLook, preset: string, clip: string | null, body = "k1"): AvatarDebugView {
  return Object.freeze({ look, preset, clip, body });
}
