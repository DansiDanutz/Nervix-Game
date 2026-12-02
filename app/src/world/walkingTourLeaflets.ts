/**
 * The walking tours' words: three leaflets, each a string of landmark stops with a passage to read
 * at every one. world/walkingTours.ts holds the rules (order, directions, the walk itself).
 *
 * How they are written, and what walkingTourLeaflets.test.ts holds them to:
 * - a passage is 35 to 60 words, said to the walker in the present, with things to look at from
 *   where they stand; it keeps to what the landmark stories and plaques already say
 *   (world/landmarks.ts, world/plaques.ts);
 * - a walk-on line never names a compass direction. `{wind}` is filled in from where the landmarks
 *   stand in the loaded square and `{next}` with the next stop's name, so a square that is rebuilt
 *   cannot leave a leaflet pointing the wrong way;
 * - British spelling; no prices, rewards or wagers, no promises, no digits, and no names but the
 *   square's own.
 *
 * Pure (node --test): words only.
 */

export interface TourStop {
  /** The landmark's id (world/landmarks.ts). */
  readonly landmark: string;
  readonly passage: string;
  /** The way to the next stop, with `{wind}` and `{next}` to fill in; null at the last stop. */
  readonly walkOn: string | null;
}

export interface WalkingTour {
  readonly id: string;
  readonly title: string;
  /** One line for the map's list. */
  readonly blurb: string;
  /** In walking order: from the first, always on to the nearest stop not yet seen. */
  readonly stops: readonly TourStop[];
  /** Said at the last stop, after its passage. */
  readonly closing: string;
}

const stop = (landmark: string, passage: string, walkOn: string | null): TourStop => Object.freeze({ landmark, passage, walkOn });
const tour = (t: WalkingTour): WalkingTour => Object.freeze({ ...t, stops: Object.freeze([...t.stops]) });

export const WALKING_TOURS: readonly WalkingTour[] = Object.freeze([
  tour({
    id: "waters-way",
    title: "The Water's Way",
    blurb: "Follow the water from the basin back towards the hills it comes down from.",
    stops: [
      stop(
        "fountain",
        "Stand at the rim and watch the water climb the central column, spill over the stone tiers and settle in the wide basin. " +
          "Notice the lowest tier: it is cut wide on purpose, so that a child can reach the water. " +
          "Find the plaque on the rim. It tells you where all of this comes from.",
        "Leave the basin and walk {wind} to {next} and its green terrace.",
      ),
      stop(
        "cafe",
        "You are under the teal awning now, where the square is at its greenest. Look up at the pergola. " +
          "Every vine on it was raised from a single cutting, and the keeper can show you which stem is the oldest. " +
          "Look along the planters at the terrace edge, then back at the basin they face.",
        "Step off the terrace and walk {wind} to {next} and its hanging lanterns.",
      ),
      stop(
        "arcade",
        "Stand under the nearest arch and look along the row. Lanterns hang from the vaults between garlands and flower boxes, " +
          "and every box is in leaf, this far from the basin. Listen as you go: the fountain fades behind you, " +
          "until your own steps under the vaults are the loudest thing in the street.",
        "Carry on {wind} under the lanterns to {next}, where the street ends.",
      ),
      stop(
        "street-arch",
        "The street ends here, under the banners. Look through the arch and across the valley, where an aqueduct strides along " +
          "the hillside among cypress trees and tiled roofs. That is the road the water takes, down from the hills to the tiers " +
          "you set out from. Watch it catch the light before you turn back.",
        null,
      ),
    ],
    closing: "That is the water's way, walked from the basin to the hills. Listen for the fountain as you go back: you know now where it comes from.",
  }),
  tour({
    id: "traders-round",
    title: "The Trader's Round",
    blurb: "Walk the square as a trader does, from the arrival star to the long arcade.",
    stops: [
      stop(
        "compass-rose",
        "A trader's day in the square starts on this star, as your visit did. Look down: the paving is a shade darker where " +
          "carters rested their crates while they asked the way. Now turn slowly on the spot. " +
          "Almost every door in the district can be seen from here, and each one is somebody's living.",
        "Leave the star and walk {wind} to {next}, the door with the signboard.",
      ),
      stop(
        "merchant-house",
        "Stop on the doorstep and feel how it dips in the middle, worn by everyone who paused here to read the sign. " +
          "Look up: the signboard carries the keeper's own name. Now find the brass plaque beside the door frame. " +
          "It is blank on purpose and only ever polished, so the face it shows is your own.",
        "Turn from the door and walk {wind} to {next}, where traders agree to meet.",
      ),
      stop(
        "fountain",
        "Traders agree to meet here because it cannot be missed, and every street is measured from it. " +
          "Look round the rim at the olive trees and the stone urns, then at the benches beside the basin. " +
          "A newcomer sits there to decide which door to try first. Sit a moment and choose your own.",
        "Rise from the bench and walk {wind} to {next}, under its teal awning.",
      ),
      stop(
        "cafe",
        "A deal made at the fountain is talked over a second time here, and nobody is hurried. " +
          "Read the enamel plaque by the door: the house rules are set out in a careful hand, and one says that chairs " +
          "go back where they were found. From the terrace you can watch the whole square and be in nobody's way.",
        "Put your chair back and walk {wind} to {next}, where the shop fronts begin.",
      ),
      stop(
        "arcade",
        "Around you the houses of trade stand side by side. Look at the shop fronts set back under the arches, each with its own awning. " +
          "Then find the plaques on the piers, naming the trade first practised under each arch: a cooper, " +
          "a lamp maker, a dealer in thread and buttons. The trades have changed and the plaques have stayed.",
        null,
      ),
    ],
    closing: "That is the trader's round, from the first step on the star to the last shop front. You know the square now as the people who work it do.",
  }),
  tour({
    id: "stonecutters-eye",
    title: "A Stonecutter's Eye",
    blurb: "See the square as the masons who cut it did: the star, the tiers, the steps and the arch.",
    stops: [
      stop(
        "compass-rose",
        "Look down at the eight-pointed star set into the paving. The masons who laid it say the long point aims at the fountain, " +
          "so that nobody arriving after dark has to ask the way. Find the brass disc set flush beside one of the points, " +
          "then let your eye run along the long point and down the street.",
        "Follow the long point and walk {wind} to {next}.",
      ),
      stop(
        "fountain",
        "Count the stone tiers: three, with a central column carrying the water up through them. " +
          "Notice how low and wide the bottom one is cut, within reach of a child's hand. Run your eye round the rim to the stone urns. " +
          "Whoever cut this basin meant it to be used as well as admired.",
        "Leave the rim and walk {wind} to {next}, under the rose-coloured domes.",
      ),
      stop(
        "casino",
        "Stand at the foot of the steps, beside a plaque that is older than the doors above it. " +
          "A stone urn sits on either side of you, a gift from the district's gardeners, and a red carpet runs up the middle. " +
          "Now look up, past the tall doors, to the ribbed domes: they are the colour of dried roses.",
        "Come down to the paving and walk {wind} along the street to {next}.",
      ),
      stop(
        "street-arch",
        "The street ends at this tall arch. Step inside it and look low on the stone, beside the plaque: the masons left their marks " +
          "there, one for each who worked on the arch. Above you the banners hang from the crossbar, " +
          "and swallows nest over them every spring.",
        null,
      ),
    ],
    closing: "That is the square through a stonecutter's eye. Every stone you passed was set by a hand that signed its work.",
  }),
]);
