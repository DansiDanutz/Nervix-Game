/**
 * M4 construction sites: the plots members hold, drawn as scaffolding with a
 * "Coming soon" sign until the shop opens. Pure and frozen (no React, no
 * three), so Node tests it.
 *
 * - The directory read (useWorldDirectory) publishes the sites into
 *   `constructionSiteStore`; the house layer (<MerchantHouses>) reads it, so
 *   the scene shell needs no new prop and the directory is fetched once.
 * - sitesOnPlots pairs each site with its manifest plot. Unlike runtime K2
 *   houses, a scaffold also stands on plots Blender already built: it is an
 *   overlay in front of the facade, never a second building.
 * - scaffoldLayout is the scaffold in the plot's frame: +z points out of the
 *   facade into the street (the plot's outward), origin at the door threshold.
 */
import type { ConstructionSite } from "../net/api/world";

interface PlotRef {
  readonly id: string;
  readonly door: { readonly x: number; readonly z: number; readonly yaw: number };
}

export interface SiteOnPlot<P extends PlotRef> {
  readonly site: ConstructionSite;
  readonly plot: P;
}

export function sitesOnPlots<P extends PlotRef>(sites: readonly ConstructionSite[], plots: readonly P[]): readonly SiteOnPlot<P>[] {
  const byId = new Map(plots.map((p) => [p.id, p]));
  return Object.freeze(sites.flatMap((site) => {
    const plot = byId.get(site.plotId);
    return plot ? [Object.freeze({ site, plot })] : [];
  }));
}

/** Scaffold sizes (m). The facade is about 6 m wide at a small plot; the frame stands just in front of it. */
export const SCAFFOLD = Object.freeze({
  width: 6.4,
  height: 6.6,
  /** Distance of the frame from the facade, into the street. */
  offset: 0.9,
  /** Depth between the frame's front and back poles. */
  depth: 0.9,
  levels: 3,
  pole: 0.06,
  plank: Object.freeze({ thickness: 0.05, depth: 0.32 }),
  /** The "Coming soon" board, on two posts further out in the street. */
  sign: Object.freeze({ width: 2.2, height: 1.1, post: 0.06, bottom: 1.0, out: 2.6 }),
});

export interface Box {
  readonly position: readonly [number, number, number];
  readonly size: readonly [number, number, number];
}

export interface ScaffoldLayout {
  readonly poles: readonly Box[];
  readonly planks: readonly Box[];
  readonly braces: readonly (Box & { readonly roll: number })[];
  readonly sign: { readonly board: Box; readonly posts: readonly Box[] };
}

const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number): Box =>
  Object.freeze({ position: Object.freeze([x, y, z] as const), size: Object.freeze([sx, sy, sz] as const) });

/** Every part of the scaffold, in the plot's frame. Deterministic and frozen. */
export function scaffoldLayout(s = SCAFFOLD): ScaffoldLayout {
  const half = s.width / 2;
  const front = s.offset + s.depth;
  const columns = [-half, 0, half];
  const poles = columns.flatMap((x) => [s.offset, front].map((z) => box(x, s.height / 2, z, s.pole, s.height, s.pole)));
  const levelY = Array.from({ length: s.levels }, (_, i) => ((i + 1) * s.height) / (s.levels + 0.4));
  const planks = levelY.map((y) => box(0, y, s.offset + s.depth / 2, s.width + 0.3, s.plank.thickness, s.depth + s.plank.depth / 2));
  const rails = levelY.map((y) => box(0, y + 0.9, front, s.width, s.pole, s.pole));
  const bay = s.width / 2;
  const braces = [-1, 1].map((side) => Object.freeze({
    ...box((side * bay) / 2, s.height / 2, front, Math.hypot(bay, s.height * 0.6), s.pole, s.pole),
    roll: side * Math.atan2(s.height * 0.6, bay),
  }));
  const { sign } = s;
  const board = box(0, sign.bottom + sign.height / 2, front + sign.out, sign.width, sign.height, 0.06);
  const posts = [-1, 1].map((side) => box((side * (sign.width - 0.3)) / 2, (sign.bottom + sign.height) / 2, front + sign.out - 0.05, sign.post, sign.bottom + sign.height, sign.post));
  return Object.freeze({
    poles: Object.freeze(poles),
    planks: Object.freeze([...planks, ...rails]),
    braces: Object.freeze(braces),
    sign: Object.freeze({ board, posts: Object.freeze(posts) }),
  });
}

/** The sign's words: fixed, never a merchant's name (an unverified name is not published before approval). */
export const COMING_SOON = Object.freeze({ title: "Coming soon", subtitle: "A new shop is being built here" });

/** The scene node name of a construction site (E2E and debugging target). */
export const constructionSiteName = (plotId: string) => `construction_site_${plotId}`;

export interface SiteStore {
  readonly get: () => readonly ConstructionSite[];
  readonly set: (next: readonly ConstructionSite[]) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createSiteStore(initial: readonly ConstructionSite[] = Object.freeze([])): SiteStore {
  let current = initial;
  let listeners: ReadonlyArray<() => void> = [];
  return Object.freeze({
    get: () => current,
    set: (next: readonly ConstructionSite[]) => {
      if (next === current) return;
      current = Object.freeze([...next]);
      listeners.forEach((l) => l());
    },
    subscribe: (listener: () => void) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
  });
}

/** The one construction-site store for the running client. */
export const constructionSiteStore = createSiteStore();
