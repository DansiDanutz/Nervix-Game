// E1: there is no legacy district to fall back to. A district without an arrival square, or whose
// square failed to load, is an error the player is told about, not a different scene.

/** Error text when a loaded district layout has no runtime_layout.plaza; null while loading or when present. */
export function missingArrivalMessage(layout: { plaza?: unknown } | null, base: string): string | null {
  if (!layout || layout.plaza) return null;
  return `This district has no arrival square: no runtime_layout.plaza in ${base}manifest.json.`;
}

/** Error text when the arrival square GLB failed to load or parse. */
export function arrivalFailedMessage(reason: string): string {
  return `Arrival square failed to load (${reason}).`;
}
