/** The place hint text: where the player is and, on the plaza, the controls. Pure (node --test). */
import type { Place } from "../scene/slice";

export function placeLabel(place: Place, controls: { readonly mouseSteer: boolean }): string {
  if (place.kind === "plaza") {
    const steer = controls.mouseSteer ? " · mouse steers" : "";
    return `Plaza · WASD to walk${steer} · Shift to run · drag to look · Q/R turn`;
  }
  if (place.kind === "venue") return "OpenPlayers Casino salon · take a seat at a poker table to play · a merchant house is in the right alcove · Esc returns to the plaza";
  return `${place.door.label} · Esc returns to the plaza`;
}
