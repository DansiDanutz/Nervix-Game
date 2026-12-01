/**
 * Districts the app can load, chosen by `?district=<id>`. Ids are the canonical
 * district spec ids (shared/contracts/districts/<id>.json); districts.test.ts
 * checks every shipped spec has exactly one row here (and the default row against
 * its spec). Adding a district = its spec file + one row here; the loader, resolver
 * and server need no change.
 *
 * No runtime imports: tests load this file with Node type stripping.
 */
import type { Anchor } from "./slice";

export interface DistrictEntry {
  /** Presence room alias sent on the join frame (the spec's presence-scope alias). */
  readonly presence: string;
  /** Asset folder holding manifest.json and the district GLBs; ends with "/". */
  readonly base: string;
  /** Where a fresh player arrives when the manifest has no plaza spawn. */
  readonly spawn: Readonly<Anchor>;
}

export type District = Readonly<{ id: string } & DistrictEntry>;
export type DistrictTable = Readonly<Record<string, DistrictEntry>>;

export interface DistrictResolution {
  readonly district: District;
  /** Shown to the player when the requested district could not be used. */
  readonly notice: string | null;
}

export const DEFAULT_DISTRICT_ID = "nervix_city_district_01";
const DISTRICT_ID = /^[a-z0-9][a-z0-9_-]*$/;

export const DISTRICTS: DistrictTable = Object.freeze({
  [DEFAULT_DISTRICT_ID]: Object.freeze({
    presence: "central-plaza",
    base: "/slice/",
    spawn: Object.freeze({ x: 19, z: 0.6, yaw: Math.PI / 2 }),
  }),
});

const toDistrict = (id: string, entry: DistrictEntry): District => Object.freeze({ id, ...entry });

export const DEFAULT_DISTRICT: District = toDistrict(DEFAULT_DISTRICT_ID, DISTRICTS[DEFAULT_DISTRICT_ID]);

export const isDefaultDistrict = (d: District): boolean => d.id === DEFAULT_DISTRICT_ID;

const fallback = (notice: string): DistrictResolution => Object.freeze({ district: DEFAULT_DISTRICT, notice });

/** Reads `?district=`. Never throws: a bad or unknown id gives the default district and a notice. */
export function resolveDistrict(params: URLSearchParams, table: DistrictTable = DISTRICTS): DistrictResolution {
  const id = params.get("district");
  if (id === null || id === DEFAULT_DISTRICT_ID) return Object.freeze({ district: DEFAULT_DISTRICT, notice: null });
  if (!DISTRICT_ID.test(id)) return fallback(`"${id}" is not a valid district id; showing ${DEFAULT_DISTRICT_ID}.`);
  const entry = Object.hasOwn(table, id) ? table[id] : undefined;
  if (!entry) return fallback(`Unknown district "${id}"; showing ${DEFAULT_DISTRICT_ID}.`);
  return Object.freeze({ district: toDistrict(id, entry), notice: null });
}
