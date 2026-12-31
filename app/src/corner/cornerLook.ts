/** The approved corner's light, haze and water, shared by its own view and the round square. DEV only. */
import factsText from "../../../assets/models/nervix_corner.json?raw";
import type { PlazaLighting } from "../scene/slice";
import type { WaterContext } from "../scene/waterMaterials";
import { parseCornerFacts } from "./cornerFacts";
import { hexOf } from "./cornerMaterials";

export const FACTS = parseCornerFacts(factsText);
/** A thin warm veil on the far hills only; the corner itself stays clear. */
export const HAZE = Object.freeze({ near: 55, far: 620 });
/** Light for what is not baked: the player, glass and lamp frames. The ground is the sunlit paving. */
export const FILL = Object.freeze({ sky: "#b9b4e0", ground: "#d9a27c", intensity: 1.5 });
/** The pool mirrors pale stone as much as sky; falling water is nearly clear. */
const POOL_MIRROR = "#9dbdb8";
const FALLING_WATER = "#c9dcdc";

/** The corner's light in the shape the game's post chain reads. */
export const LIGHTING: PlazaLighting = {
  background: hexOf(FACTS.sky.horizon),
  fog: { color: hexOf(FACTS.sky.horizon), ...HAZE },
  sun: { position: [...FACTS.sun.toward], color: hexOf(FACTS.sun.colour), intensity: FACTS.sun.strength },
  hemisphere: { ...FILL },
  view: { toneMapping: "agx", exposure: FACTS.exposure, look: "punchy" },
};

export const waterLook = (time: { value: number }, fountain: { x: number; z: number }): WaterContext => ({
  time, center: [fountain.x, fountain.z], sky: POOL_MIRROR, fallColor: FALLING_WATER, sunDirection: [...FACTS.sun.toward], sunColor: hexOf(FACTS.sun.colour),
});
