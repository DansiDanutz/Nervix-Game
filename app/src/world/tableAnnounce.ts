/** Screen-reader lines for the poker-seat flow. Pure. */
import type { TableState } from "./tableSession.ts";

export const SEAT_PROMPT = "Take a seat";
export const RETURN_ANNOUNCEMENT = "Back on the street outside the OpenPlayers Casino";

const LAUNCHING = "Seated at the poker table. Opening OpenPlayers in a new window";
const BLOCKED = "The OpenPlayers window did not open. Press Open OpenPlayers, or Leave table";
const PLAYING = "Playing at OpenPlayers, close the app to return";

export function tableAnnouncement(state: TableState): string | null {
  switch (state.kind) {
    case "roaming":
      return state.returned ? RETURN_ANNOUNCEMENT : null;
    case "seated":
      return state.phase === "launching" ? LAUNCHING : BLOCKED;
    case "playing":
      return PLAYING;
    case "returning":
      return null;
  }
}
