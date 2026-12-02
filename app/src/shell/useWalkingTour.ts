import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { playerPose } from "../player/poseStore";
import type { Marker } from "../scene/marker";
import { announcer } from "../world/announce";
import { LANDMARKS } from "../world/landmarks";
import { tallyStore } from "../world/tallyStore";
import { TOUR_TOOLS, WALKING_TOURS, walksStore } from "../world/walkingTourStore";
import { serialiseWalks, stopDistance, tourAnnouncement, walksFrom, walksKey, type TourWorld } from "../world/walkingTours";

interface WalkingTourInput {
  /** The player has walked off the spawn (App.tsx): no tour starts, and nothing is announced, before. */
  exploring: boolean;
  placeKind: string;
  /** The landmarks as placed; empty away from the square. */
  markers: readonly Marker[];
}

/** The browser's own storage, or null where even the accessor throws (blocked site data, a sandboxed preview). */
function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readKept(key: string): string | null {
  try {
    return browserStorage()?.getItem(key) ?? null;
  } catch {
    // Storage is blocked: the record starts empty and lasts for this visit.
    return null;
  }
}

function writeKept(key: string, walked: readonly string[]): void {
  try {
    browserStorage()?.setItem(key, serialiseWalks(walked));
  } catch {
    // Full or blocked. A keepsake never interrupts play: the walk still counts for this visit.
  }
}

/**
 * Opens the walks of whoever is signed in and keeps them written. The account is the one the
 * tally is open for (shell/useTally.ts asks the server who is signed in), so the two keepsakes
 * always belong to the same player. Another tab may have written since: what is stored is merged
 * in, never replaced, and its writes are taken in as they land.
 */
function useKeptWalks(userId: string | null): void {
  useEffect(() => {
    const key = walksKey(userId);
    if (key === null) {
      walksStore.dispatch({ type: "open", userId: null, walked: [] });
      return;
    }
    walksStore.dispatch({ type: "open", userId, walked: walksFrom(readKept(key), WALKING_TOURS) });
    let saved = walksStore.get().walked;
    const onChange = () => {
      if (walksStore.get().userId !== userId || walksStore.get().walked === saved) return;
      const raw = readKept(key);
      walksStore.dispatch({ type: "merge", walked: walksFrom(raw, WALKING_TOURS) });
      saved = walksStore.get().walked;
      // The same words again would tell the other tabs nothing.
      if (serialiseWalks(saved) !== raw) writeKept(key, saved);
    };
    // The other tab's write: untrusted like any read, so it comes in through the model.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key || walksStore.get().userId !== userId) return;
      walksStore.dispatch({ type: "merge", walked: walksFrom(event.newValue, WALKING_TOURS) });
    };
    const unsubscribe = walksStore.subscribe(onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      unsubscribe();
    };
  }, [userId]);
}

/**
 * Walks the tour under way (world/walkingTours.ts decides everything): tells the model when a
 * tour may start, measures the player against the stop from the slow pose store, announces each
 * stop once through the polite live region, and keeps the record of walks taken in this browser.
 * A tour ends when the player leaves the square. Nothing is sent anywhere and nothing is granted.
 */
export function useWalkingTour({ exploring, placeKind, markers }: WalkingTourInput): void {
  const allowed = exploring && placeKind === "plaza";
  useEffect(() => walksStore.dispatch({ type: "allow", allowed }), [allowed]);

  const userId = useSyncExternalStore(tallyStore.subscribe, () => tallyStore.get().userId);
  useKeptWalks(userId);

  const world = useMemo<TourWorld>(() => ({ tours: WALKING_TOURS, landmarks: LANDMARKS, markers, tools: TOUR_TOOLS }), [markers]);
  const active = useSyncExternalStore(walksStore.subscribe, () => walksStore.get().active);

  // Arriving and walking on. Measured at once as well: the pose store is silent while the player stands still.
  useEffect(() => {
    if (!active) return;
    const measure = () => {
      const pose = playerPose.get();
      const distance = pose ? stopDistance(walksStore.get().active, world, pose) : null;
      if (distance !== null) walksStore.dispatch({ type: "near", distance });
    };
    measure();
    return playerPose.subscribe(measure);
  }, [active, world]);

  // Each stop is said once: `active` is a new object only when the walk moves on.
  const worldNow = useRef(world);
  worldNow.current = world;
  useEffect(() => {
    const text = tourAnnouncement(active, worldNow.current);
    if (text) announcer.announce(text);
  }, [active]);
}
