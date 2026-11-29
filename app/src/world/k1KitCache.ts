/**
 * One shared K1 manifest load for every skinned avatar (C7): the first caller fetches and parses
 * kits/k1/manifest.json, everyone after reuses the same promise and the same frozen kit. A failed
 * fetch or an invalid manifest is not cached, so a later avatar retries.
 *
 * No runtime imports (unit-tested with Node type stripping): fetch and the parser are injected.
 * world3d/k1Dress.ts wires it to window.fetch and locomotionKit.parseK1Kit.
 */

export interface ManifestResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export type FetchManifest = (url: string) => Promise<ManifestResponse>;

export interface K1KitLoader<Kit> {
  /** The shared load (started on the first call). */
  (): Promise<Kit>;
  /** The kit once it has loaded, else null: a later mount can start dressed instead of loading. */
  readonly peek: () => Kit | null;
}

export function createK1KitLoader<Kit>(kitDir: string, fetchImpl: FetchManifest, parse: (json: unknown) => Kit): K1KitLoader<Kit> {
  let cached: Promise<Kit> | null = null;
  let loaded: Kit | null = null;
  const fetchOnce = async (): Promise<Kit> => {
    const res = await fetchImpl(`${kitDir}/manifest.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const kit = parse(await res.json());
    loaded = kit;
    return kit;
  };
  const load = () => {
    if (!cached) {
      cached = fetchOnce().catch((error: unknown) => {
        cached = null;
        throw error;
      });
    }
    return cached;
  };
  return Object.assign(load, { peek: () => loaded });
}
