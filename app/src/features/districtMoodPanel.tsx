/** Side-menu entry for switching between Golden Hour and Festival Night (N does the same). */
import { useSyncExternalStore } from "react";
import { districtMoodStore, type DistrictMood } from "../scene/districtMood";
import type { PanelFeature } from "./panelContext";

export function moodButtonLabel(mood: DistrictMood): string {
  return mood === "night" ? "Golden hour (N)" : "Festival night (N)";
}

function DistrictMoodButton() {
  const mood = useSyncExternalStore(districtMoodStore.subscribe, districtMoodStore.get);
  return (
    <button
      type="button"
      className="app__account"
      aria-pressed={mood === "night"}
      onClick={() => districtMoodStore.toggle()}
    >
      {moodButtonLabel(mood)}
    </button>
  );
}

export const districtMoodPanel: PanelFeature = {
  // Right under Postcard (41): the other visual world mode with a single-key shortcut.
  id: "district-mood",
  slot: "side",
  order: 42,
  render: ({ entered }) => entered && <DistrictMoodButton />,
};
