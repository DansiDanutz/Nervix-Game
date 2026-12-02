/**
 * Whether today's notice has been opened today (the menu entry's unread dot). Remembered in this
 * browser only, under world/noticeBoard.ts NOTICE_STORAGE_KEY; the rule is the model's. Where site
 * data is blocked nothing is remembered: the dot simply stays, and the board works all the same.
 */
import { useState } from "react";
import { NOTICE_STORAGE_KEY, isUnread, readMark } from "../world/noticeBoard";

/** localStorage, or null where even the accessor throws (blocked site data, sandboxed preview). */
function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function storedMark(): string | null {
  try {
    return storage()?.getItem(NOTICE_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

/** Marks the notice of `now`'s day as read. A refused write is not an error for the player: the dot stays. */
export function markNoticeRead(now: Date = new Date()): void {
  try {
    storage()?.setItem(NOTICE_STORAGE_KEY, readMark(now));
  } catch {
    // Storage full or refused: nothing to tell the player, and nothing else depends on it.
  }
}

/** Read once when the menu entry mounts: the entry remounts each time the menu or the panel opens. */
export function useNoticeUnread(): boolean {
  const [unread] = useState(() => isUnread(storedMark(), new Date()));
  return unread;
}
