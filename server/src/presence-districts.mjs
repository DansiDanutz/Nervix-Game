/**
 * District scoping for presence rooms. A room is one place inside one district:
 * its key is `${districtId}:${place}` and stays server-side; frames carry the
 * bare place. The district registry is shared/contracts/districts (loaded once
 * per attachPresence unless injected); a client names its district in `join`
 * by presence name or canonical id, or gets the default district.
 */
import { fileURLToPath } from "node:url";

import { loadRegistry } from "../../shared/contracts/districts/district-registry.mjs";

const SPEC_DIR = fileURLToPath(new URL("../../shared/contracts/districts/", import.meta.url));

/** The live district registry. */
export const loadDistricts = () => loadRegistry(SPEC_DIR);

export const roomKey = (districtId, place) => `${districtId}:${place}`;

/** The bare place of a room key (what the wire carries). */
export const placeOfRoom = (key) => key.slice(key.indexOf(":") + 1);

/** Returns `registry`, or throws when it cannot serve the default district (fail fast at startup). */
export function requireDefaultDistrict(registry) {
  if (typeof registry?.get !== "function" || !registry.get(registry.defaultId)) {
    throw new Error(`presence: the default district ${registry?.defaultId} is not in the district registry`);
  }
  return registry;
}

/** (requested) => the district spec: the default when absent, null when unknown or not a string. */
export function createDistrictResolver(registry) {
  const fallback = registry.get(registry.defaultId);
  return (requested) => {
    if (requested === undefined) return fallback;
    return typeof requested === "string" ? registry.byPresenceName(requested) ?? null : null;
  };
}
