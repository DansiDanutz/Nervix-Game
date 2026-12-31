/** The place hint text: where the player is and, on the plaza, the controls. Pure (node --test). */
import type { Place } from "../scene/slice";

export function placeLabel(place: Place, controls: { readonly mouseSteer: boolean; readonly touch?: boolean }): string {
  if (controls.touch) return touchLabel(place);
  if (place.kind === "plaza") {
    const steer = controls.mouseSteer ? " · mouse steers" : "";
    return `Plaza · WASD to walk${steer} · Shift to run · drag to look · Q/R turn`;
  }
  if (place.kind === "venue") return "OpenPlayers Casino salon · take a seat at a poker table to play · a merchant house is in the right alcove · Esc returns to the plaza";
  return `${place.door.label} · Esc returns to the plaza`;
}

/** The same for a finger: the pad's arrows and buttons, never a key. Short enough for one line on a phone. */
function touchLabel(place: Place): string {
  if (place.kind === "plaza") return "Plaza · arrows to walk · drag to look";
  if (place.kind === "venue") return "OpenPlayers Casino · walk to a table to play";
  return place.door.label;
}
