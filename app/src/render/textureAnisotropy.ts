/**
 * Anisotropic filtering for every image texture the world draws.
 *
 * The paving, roofs and lightmap are seen at grazing angles from eye level; with plain trilinear
 * filtering the cobbles blur to mush a few metres out (clarity audit A1: far paving +60-170%
 * Laplacian at 16x, no measurable fps cost). One shared level, clamped to what the renderer offers:
 * WebGL reads `capabilities.getMaxAnisotropy()`, the common (WebGPU) renderer `getMaxAnisotropy()`
 * (16 on WebGPU).
 *
 * `sharpenTextures` raises the sampler setting on the textures of a loaded GLB in place: it is
 * sampler state, idempotent and never lowered, so the shared loader cache can safely carry it.
 * No runtime imports: unit-tested with Node type stripping.
 */

/** The level every world texture asks for; the renderer clamps it to its maximum. */
export const TEXTURE_ANISOTROPY = 16;

/** Material slots that hold image textures sampled on surfaces (all of them benefit at grazing angles). */
export const IMAGE_TEXTURE_SLOTS = Object.freeze([
  "map",
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "lightMap",
  "aoMap",
  "emissiveMap",
  "alphaMap",
  "bumpMap",
  "displacementMap",
  "specularMap",
] as const);

type TextureLike = { isTexture?: boolean; anisotropy: number; needsUpdate?: boolean };
/** Structural Object3D: three's Object3D and Mesh satisfy it. */
export type TextureHost = { readonly isMesh?: boolean; readonly material?: unknown; readonly children: readonly TextureHost[] };
/** WebGLRenderer has `capabilities.getMaxAnisotropy`; the common (WebGPU) Renderer `getMaxAnisotropy`. */
export type AnisotropyRenderer = { capabilities?: { getMaxAnisotropy?: () => number }; getMaxAnisotropy?: () => number };

/** The renderer's maximum anisotropy, or 1 (none) when it reports nothing. */
export function rendererMaxAnisotropy(gl: AnisotropyRenderer): number {
  const max = gl.capabilities?.getMaxAnisotropy?.() ?? gl.getMaxAnisotropy?.();
  return typeof max === "number" && Number.isFinite(max) ? max : 1;
}

/** TEXTURE_ANISOTROPY clamped to [1, rendererMax]. */
export function anisotropyLevel(rendererMax: number): number {
  if (!Number.isFinite(rendererMax)) return 1;
  return Math.max(1, Math.min(TEXTURE_ANISOTROPY, Math.floor(rendererMax)));
}

const isTexture = (v: unknown): v is TextureLike => !!v && typeof v === "object" && (v as TextureLike).isTexture === true;

function collect(node: TextureHost, into: Set<TextureLike>): void {
  if (node.isMesh && node.material) {
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const m of materials) {
      if (!m || typeof m !== "object") continue;
      for (const slot of IMAGE_TEXTURE_SLOTS) {
        const t = (m as Record<string, unknown>)[slot];
        if (isTexture(t)) into.add(t);
      }
    }
  }
  for (const child of node.children) collect(child, into);
}

/**
 * Raises every image texture under `root` to at least `level` (never lowers one). Returns how many
 * distinct textures changed; a changed texture is flagged for re-upload.
 */
export function sharpenTextures(root: TextureHost, level: number): number {
  const textures = new Set<TextureLike>();
  collect(root, textures);
  let changed = 0;
  for (const t of textures) {
    if (t.anisotropy >= level) continue;
    t.anisotropy = level;
    t.needsUpdate = true;
    changed++;
  }
  return changed;
}

export type AnisotropyStats = { readonly textures: number; readonly min: number | null; readonly max: number | null };

/** The live anisotropy of every distinct image texture under `root` (read-only; for the DEV probe). */
export function anisotropyStats(root: TextureHost): AnisotropyStats {
  const textures = new Set<TextureLike>();
  collect(root, textures);
  if (textures.size === 0) return { textures: 0, min: null, max: null };
  const levels = [...textures].map((t) => t.anisotropy);
  return { textures: textures.size, min: Math.min(...levels), max: Math.max(...levels) };
}
