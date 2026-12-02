import { useEffect, useState, useSyncExternalStore } from "react";
import { escapeLayers } from "../input/escapeLayers";
import {
  GUIDE_FINDER_STORAGE_KEY, GUIDE_POINTER_MS, guideSpot, pointerDue, pointerShowing, pointerStays, readGuideMemory, remember, writeGuideMemory,
  type GuideMemory,
} from "../world/guideFinder";
import { townGuide } from "../world/townGuide";

/** While the menu or a panel is open the pointer waits, and looks again this often (ms). */
const PANEL_RECHECK_MS = 1000;

interface GuidePointerInput {
  /** Past the gate and off the arrival spot: never true on the first untouched frame. */
  exploring: boolean;
  atPlaza: boolean;
  /** A seal prompt or a plaque card is up, photo mode is on, or the player sits at a table. */
  busy: boolean;
}

/** What this browser remembers of the guide. Blocked site data remembers nothing: the pointer may then show once per visit. */
function storedMemory(): GuideMemory {
  try {
    return readGuideMemory(window.localStorage.getItem(GUIDE_FINDER_STORAGE_KEY));
  } catch {
    return readGuideMemory(null);
  }
}

function storeMemory(memory: GuideMemory): void {
  try {
    window.localStorage.setItem(GUIDE_FINDER_STORAGE_KEY, writeGuideMemory(memory));
  } catch {
    // Storage full or refused: nothing to tell the player, and this visit still remembers.
  }
}

/**
 * The one-time pointer to the town guide (world/guideFinder.ts holds the rules; ui/GuidePointer.tsx
 * shows the line). Once the player explores the square with the guide in the scene, and has never
 * met the guide in this browser, the line shows once for a few seconds. Meeting the guide is
 * remembered from the guide's own store, and ends it for good.
 */
export function useGuidePointer({ exploring, atPlaza, busy }: GuidePointerInput): void {
  const [memory, setMemory] = useState<GuideMemory>(storedMemory);
  const spot = useSyncExternalStore(guideSpot.subscribe, guideSpot.get);
  const showing = useSyncExternalStore(pointerShowing.subscribe, pointerShowing.get);
  const [recheck, setRecheck] = useState(0);

  // Remembered the moment it changes, so a second tab or the next visit knows too.
  useEffect(() => {
    if (memory.met || memory.pointed) storeMemory(memory);
  }, [memory]);

  // Walking up to the guide (world/townGuide.ts counts the visits) is meeting them.
  useEffect(() => {
    const meet = () => {
      if (townGuide.get().visits > 0) setMemory((m) => remember(m, { met: true }));
    };
    meet();
    return townGuide.subscribe(meet);
  }, []);

  // Show it once. An open menu or panel is read when the rest is ready, and looked at again shortly.
  useEffect(() => {
    const now = { exploring, atPlaza, guideInScene: spot !== null, memory, busy };
    if (pointerDue({ ...now, panelOpen: escapeLayers.hasOpen() })) {
      pointerShowing.set(true);
      setMemory((m) => remember(m, { pointed: true }));
      return undefined;
    }
    // Only a panel is in the way: nothing tells the shell when it closes, so look again.
    if (!pointerDue({ ...now, panelOpen: false })) return undefined;
    const timer = window.setTimeout(() => setRecheck((n) => n + 1), PANEL_RECHECK_MS);
    return () => window.clearTimeout(timer);
  }, [exploring, atPlaza, spot, memory, busy, recheck]);

  // Put it away after a few seconds, or at once when something else comes up or the guide speaks.
  useEffect(() => {
    if (!showing) return undefined;
    if (!pointerStays({ atPlaza, busy, met: memory.met })) {
      pointerShowing.set(false);
      return undefined;
    }
    const timer = window.setTimeout(() => pointerShowing.set(false), GUIDE_POINTER_MS);
    return () => window.clearTimeout(timer);
  }, [showing, atPlaza, busy, memory.met]);

  // The line never outlives the shell that showed it.
  useEffect(() => () => pointerShowing.set(false), []);
}
