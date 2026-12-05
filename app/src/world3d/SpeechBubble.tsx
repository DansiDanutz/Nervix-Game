/**
 * The one speech bubble of the world: player chat (ChatBubbles.tsx) and townsfolk captions
 * (scene/Pedestrians.tsx) both draw through it, so a caption reads as part of the same world.
 * Put it in a group at the speaker's feet; the label floats just over their head. Real DOM
 * text, display only: no interaction.
 */
import { WorldLabel } from "../scene/WorldLabel";
import { SPEECH_Z_RANGE } from "../scene/labelPlacement";
import "./ChatBubbles.css";

/** Bubble height above the ground (m): just over a 1.8 m figure. */
const BUBBLE_Y = 2.35;
/** WorldLabel's distanceFactor: the bubble shrinks with its distance from the camera. */
const BUBBLE_DISTANCE_FACTOR = 10;
/** Closer than this (m) the bubble stops growing: a speaker one step away stays readable, not huge. */
export const BUBBLE_NEAR_DISTANCE = 6;
/** [nearest, farthest] z-index: above every place label, and a nearer bubble above a farther one. */
const BUBBLE_Z_RANGE = SPEECH_Z_RANGE;
const BUBBLE_OFFSET: readonly [number, number, number] = Object.freeze([0, BUBBLE_Y, 0]) as readonly [number, number, number];

/** Extra attributes for the bubble element: test ids and state for CSS (data-self). */
type DataAttributes = { readonly [name: `data-${string}`]: string | boolean };

export function SpeechBubble({ name, text, ...attributes }: { readonly name: string; readonly text: string } & DataAttributes) {
  return (
    <WorldLabel position={BUBBLE_OFFSET} center distanceFactor={BUBBLE_DISTANCE_FACTOR} nearDistance={BUBBLE_NEAR_DISTANCE} zIndexRange={BUBBLE_Z_RANGE}>
      <div className="chat-bubble" {...attributes}>
        <small>{name}</small> {text}
      </div>
    </WorldLabel>
  );
}
