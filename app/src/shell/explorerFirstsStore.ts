/**
 * The running page's explorer firsts (world/explorerFirsts.ts holds the rules): kept in this
 * browser's local storage under FIRSTS_STORAGE_KEY, read the first time anything asks, and kept in
 * step with other tabs through the storage event. Where site data is blocked the firsts still count
 * for this visit; a keepsake never interrupts play.
 */
import { useSyncExternalStore } from "react";
import { FIRSTS_STORAGE_KEY, createFirstsStore, type ExplorerFirstId, type FirstsSnapshot } from "../world/explorerFirsts";

/** The browser's own storage, or null where even the accessor throws (blocked site data, a sandboxed preview). */
function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readKept(): string | null {
  try {
    return browserStorage()?.getItem(FIRSTS_STORAGE_KEY) ?? null;
  } catch {
    // Storage is blocked: the firsts start empty and last for this visit.
    return null;
  }
}

function writeKept(raw: string): void {
  try {
    browserStorage()?.setItem(FIRSTS_STORAGE_KEY, raw);
  } catch {
    // Full or blocked: the first still shows and counts for this visit.
  }
}

export const explorerFirsts = createFirstsStore({ read: readKept, write: writeKept, now: () => new Date().toISOString() });

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === FIRSTS_STORAGE_KEY) explorerFirsts.sync(event.newValue);
  });
}

/** Records a first the player just did. A repeat, or a first another tab already kept, is quiet. */
export function recordExplorerFirst(id: ExplorerFirstId): void {
  explorerFirsts.record(id);
}

/** The firsts and the latest one found in this tab, for the panel and the toast. */
export const useExplorerFirsts = (): FirstsSnapshot =>
  useSyncExternalStore(explorerFirsts.subscribe, explorerFirsts.get, explorerFirsts.get);
