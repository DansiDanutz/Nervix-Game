/**
 * B3/B4 scene hookup: the world house directory (GET /world/houses, loaded
 * once per page and again on each worldRefresh request) joined with the doors this layout has. Door labels and NPC
 * names come from the directory, never from client code.
 *
 * - With manifest plots (B2, runtime_layout.plots) every plaza door is a plot
 *   door whose id is the plot id (the fixture builder house is slot-12); without
 *   them the plaza uses the fallback door (the Blender-built plaza house). The
 *   salon always uses its fallback door (the salon merchant). Labels come from the
 *   directory; a door whose house is not listed (suspended, unverified, or the
 *   directory failed) is closed, and every door stays closed until the
 *   directory has loaded. targetAt re-runs on PlayerController's
 *   120 ms onPosition tick with the new directory, so no stale prompt survives.
 * - Street plots for runtime K2 houses and NPCs: manifest plots, minus those
 *   Blender already built (a plot not marked built: false, or one on a Blender
 *   door) and those on the spawn-to-fountain sightline.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, type WorldHouse } from "../net/api";
import type { HouseDoor } from "../scene/HouseDoors";
import { openplayersDoor, testBuilderDoor, type SliceLayout } from "../scene/slice";
import { joinHouseDirectory, loadWorldHouses, type SlicePlot } from "./houseDirectory";
import { builtPlotIds, clearOfSightline } from "./plotGuards";
import { constructionSiteStore } from "./constructionSites";
import { worldRefresh } from "./worldRefresh";

export interface WorldDirectory {
  /** The directory; null until loaded, [] after a failure (every door closed). */
  readonly houses: readonly WorldHouse[] | null;
  readonly plazaDoors: readonly HouseDoor[];
  readonly salonDoors: readonly HouseDoor[];
  /** Plots runtime K2 houses and NPCs may stand on. */
  readonly streetPlots: readonly SlicePlot[];
  /** Plots Blender already built: never drawn twice. */
  readonly builtPlotIds: ReadonlySet<string>;
}

/** No plots: a pre-B2 manifest, no layout yet, or the salon (never on a street plot). */
export const NO_PLOTS: readonly SlicePlot[] = Object.freeze([]);

export function worldDirectory(houses: readonly WorldHouse[] | null, layout: SliceLayout | null, plots: readonly SlicePlot[] = layout?.plots ?? NO_PLOTS): WorldDirectory {
  const plazaFallback = [testBuilderDoor(layout)];
  const salonFallback = layout ? [openplayersDoor(layout)] : [];
  const plaza = joinHouseDirectory({ houses, plots, fallbackDoors: plazaFallback });
  // The salon house is reached inside the venue, never on a street plot.
  const salon = joinHouseDirectory({ houses, plots: NO_PLOTS, fallbackDoors: salonFallback });
  const arrival = layout?.plaza;
  const blenderDoors = arrival && layout ? [arrival.testBuilderDoor, layout.facadeDoor] : [];
  const modelledIds = plots.filter((p) => p.built !== false).map((p) => p.id);
  const fallbackIds = [...plazaFallback, ...salonFallback].map((d) => d.id);
  return Object.freeze({
    houses,
    plazaDoors: plaza.doors,
    salonDoors: salon.doors,
    streetPlots: arrival ? clearOfSightline(plots, arrival.spawn, arrival.fountain) : NO_PLOTS,
    builtPlotIds: builtPlotIds(plots, blenderDoors, [...fallbackIds, ...modelledIds]),
  });
}

/** The directory entry of a house, or null when it is not listed. */
export function directoryHouse(directory: WorldDirectory, propertyId: string): WorldHouse | null {
  return directory.houses?.find((h) => h.propertyId === propertyId) ?? null;
}

export function useWorldDirectory(layout: SliceLayout | null, enabled = true): WorldDirectory {
  const [houses, setHouses] = useState<readonly WorldHouse[] | null>(null);
  // The directory drawn now: a failed refresh keeps it (loadWorldHouses), only the first read fails closed.
  const drawn = useRef<readonly WorldHouse[] | null>(null);
  // B3/B5: the deed wizard asks for a fresh read after a hold, an opening, a closing or a release.
  const version = useSyncExternalStore(worldRefresh.subscribe, worldRefresh.version, worldRefresh.version);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    // One read: open houses become doors; construction sites (M4) go to the house layer's store.
    const read = async () => {
      const directory = await api.worldDirectory();
      if (live) constructionSiteStore.set(directory.sites);
      return directory.houses;
    };
    const onError = (e: unknown) => console.error(drawn.current ? "[world] house directory refresh failed; keeping the street as drawn" : "[world] house directory unavailable; merchant doors closed", e);
    void loadWorldHouses(read, onError, drawn.current).then((list) => {
      if (!live) return;
      drawn.current = list;
      setHouses(list);
    });
    return () => {
      live = false;
    };
  }, [version, enabled]);
  return useMemo(() => worldDirectory(houses, layout), [houses, layout]);
}
