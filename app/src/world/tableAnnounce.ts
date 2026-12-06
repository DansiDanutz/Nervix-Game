/** Screen-reader lines for the poker-seat flow. Pure: the venue name comes in from the caller (VENUE_LABEL). */
import type { TableState } from "./tableSession.ts";

export const SEAT_PROMPT = "Take a seat";
/** The table-app button label, shared by the overlay and the blocked announcement. */
export const OPEN_TABLE_APP = "Open the table app";
export const returnAnnouncement = (venue: string): string => `Back at your seat in the ${venue}`;

export const PLAYING_ANNOUNCEMENT = "Seated at the poker table. The table app opened in its own window, close the app to return to this seat";
export const BLOCKED_ANNOUNCEMENT = `The table app window did not open. Press ${OPEN_TABLE_APP}, or Leave table`;
export const UNAVAILABLE_ANNOUNCEMENT = "The table app is not available right now. Press Leave table to return";

export function tableAnnouncement(state: TableState, venue: string): string | null {
  switch (state.kind) {
    case "roaming":
      return state.returned ? returnAnnouncement(venue) : null;
    case "seated":
      return state.phase === "blocked" ? BLOCKED_ANNOUNCEMENT : UNAVAILABLE_ANNOUNCEMENT;
    case "playing":
      return PLAYING_ANNOUNCEMENT;
    case "returning":
      return null;
  }
}
