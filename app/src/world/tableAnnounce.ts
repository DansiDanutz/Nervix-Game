/** Screen-reader lines for the poker-seat flow. Pure. */
import type { TableState } from "./tableSession.ts";

export const SEAT_PROMPT = "Take a seat";
export const RETURN_ANNOUNCEMENT = "Back on the street outside the OpenPlayers Casino";

export const PLAYING_ANNOUNCEMENT = "Seated at the poker table. OpenPlayers opened in its own window, close the app to return";
export const BLOCKED_ANNOUNCEMENT = "The OpenPlayers window did not open. Press Open OpenPlayers, or Leave table";
export const UNAVAILABLE_ANNOUNCEMENT = "OpenPlayers is not available right now. Press Leave table to return";

export function tableAnnouncement(state: TableState): string | null {
  switch (state.kind) {
    case "roaming":
      return state.returned ? RETURN_ANNOUNCEMENT : null;
    case "seated":
      return state.phase === "blocked" ? BLOCKED_ANNOUNCEMENT : UNAVAILABLE_ANNOUNCEMENT;
    case "playing":
      return PLAYING_ANNOUNCEMENT;
    case "returning":
      return null;
  }
}
