/**
 * Which meshes ask for a lightmap. The arrival export flags whole objects
 * (node extras.lightmap) and each baked material (material extras.lightmap);
 * an object can mix baked primitives with unbaked ones (window glow, lantern
 * glass) whose material has no lightmap texture. The object flag therefore
 * only covers primitives that carry a uv1 lightmap texture, so those
 * unbaked primitives are drawn lit instead of being reported as broken.
 */

/** extras.lightmap === true (the same test as bakedLighting.ts lightmapFlag; kept import-free for node --test). */
const flagged = (u: unknown) => typeof u === "object" && u !== null && (u as Record<string, unknown>).lightmap === true;

export function lightmapRequested(materialData: unknown, ancestorData: readonly unknown[], hasLightmapTexture: boolean): boolean {
  if (flagged(materialData)) return true;
  return hasLightmapTexture && ancestorData.some(flagged);
}
