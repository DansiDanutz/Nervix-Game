import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Marker } from "../scene/marker";
import { distanceToMarker } from "../scene/marker";
import { playerPose, type PlayerPose } from "../player/poseStore";
import { HERE_M, whereFrom, wind } from "../world/bearing";
import { compassCaption, compassView, labelCharDeg, spokenWaitMs, type CompassTools, type StripPip } from "../world/compass";
import { guideSpot } from "../world/guideFinder";
import { LANDMARKS } from "../world/landmarks";
import { questDestination, type QuestState } from "../world/questFlow";
import { tourStopNow, walksStore } from "../world/walkingTourStore";
import "./CompassStrip.css";

const TOOLS: CompassTools = { distanceTo: distanceToMarker, whereFrom, wind, hereM: HERE_M };
const PERCENT = 100;
const left = (x: number) => ({ left: `${(x * PERCENT).toFixed(2)}%` });

export interface CompassStripProps {
  markers: readonly Marker[];
  quest: QuestState | null;
  /**
   * Exploring the plaza. Never on the first untouched frame (AGENTS.md), behind the gate or the
   * arrival overlay, or inside a house or the salon.
   */
  show: boolean;
}

/** The text, changing no more often than once a second: a screen reader is given a settled line. */
function useSpoken(text: string): string {
  const [spoken, setSpoken] = useState(text);
  const [mountedAt] = useState(() => performance.now());
  const changedAt = useRef(mountedAt);
  useEffect(() => {
    if (text === spoken) return undefined;
    const timer = window.setTimeout(() => {
      changedAt.current = performance.now();
      setSpoken(text);
    }, spokenWaitMs(changedAt.current, performance.now()));
    return () => window.clearTimeout(timer);
  }, [text, spoken]);
  return spoken;
}

/** The drawn width of an element in pixels (0 until it is in the page). */
function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return undefined;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, width];
}

/** The window's width in CSS pixels, as a width media query reads it (0 outside a browser). */
const subscribeToResize = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};
const windowWidth = () => window.innerWidth;
const noWindowWidth = () => 0;

type StripProps = { markers: readonly Marker[]; destination: string | null };

/** The quest's destination keeps its own pip; the tour's next stop adds its ring to whichever pip it is. */
const pipClass = (p: StripPip) => ["compass__pip", p.destination ? "compass__pip--destination" : "", p.tourStop ? "compass__pip--tour" : ""].filter(Boolean).join(" ");
const pipTestId = (p: StripPip) => (p.destination ? "compass-destination" : p.tourStop ? "compass-tour-stop" : "compass-pip");

/** The band and its caption for one pose. */
function Band({ pose, markers, destination }: StripProps & { pose: PlayerPose }) {
  const [trackRef, trackPx] = useWidth();
  // The town guide, only while the figure is in the scene (scene/TownGuide.tsx reports the spot).
  const guide = useSyncExternalStore(guideSpot.subscribe, guideSpot.get);
  // The walking tour's next stop (world/walkingTours.ts): marked apart from the quest's destination.
  const tourStop = useSyncExternalStore(walksStore.subscribe, tourStopNow);
  const view = compassView({ pose, landmarks: LANDMARKS, markers, destination, guide, tourStop, charDeg: labelCharDeg(trackPx) }, TOOLS);
  const spoken = useSpoken(view.spoken);
  const wanted = view.destination;
  const stop = view.tourStop;
  // The narrowest phones set the caption beside the band, in short words (world/compass.ts, CompassStrip.css).
  const viewportPx = useSyncExternalStore(subscribeToResize, windowWidth, noWindowWidth);
  const caption = wanted ? compassCaption(wanted.name, wanted.where, viewportPx) : null;
  return (
    <div className="compass" role="img" aria-label={spoken} data-testid="compass-strip"
      data-facing={view.facing} data-destination={wanted?.id} data-arrow={wanted?.arrow ?? undefined} data-tour-stop={stop?.id}>
      <div className="compass__band" aria-hidden="true">
        <span className="compass__centre" data-testid="compass-centre" />
        <div className="compass__track" ref={trackRef}>
          {view.marks.map((m) => (
            <span key={m.bearing} className={m.letter ? "compass__mark compass__mark--cardinal" : "compass__mark"}
              data-cardinal={m.letter ?? undefined} style={left(m.x)}>{m.letter}</span>
          ))}
          {view.pips.map((p) => (
            <span key={p.id} className={pipClass(p)} data-testid={pipTestId(p)} data-landmark={p.id} data-tour-stop={p.tourStop || undefined} style={left(p.x)}>
              <span className="compass__dot" />
              {p.labelled && <span className="compass__label">{p.label}</span>}
            </span>
          ))}
          {view.guide && (
            <span className="compass__pip compass__pip--guide" data-testid="compass-guide" style={left(view.guide.x)}>
              <span className="compass__dot" />
              {view.guide.labelled && <span className="compass__label">{view.guide.label}</span>}
            </span>
          )}
        </div>
        {wanted?.arrow && <span className={`compass__arrow compass__arrow--${wanted.arrow}`} data-testid="compass-arrow" data-side={wanted.arrow} />}
        {stop?.arrow && <span className={`compass__arrow compass__arrow--tour compass__arrow--${stop.arrow}`} data-testid="compass-tour-arrow" data-side={stop.arrow} />}
      </div>
      {caption && (
        <p className="compass__caption" aria-hidden="true" data-testid="compass-caption">
          <span className="compass__dot compass__dot--destination" />
          <span className="compass__words">
            <span className="compass__name">{caption.name}</span>
            <span className="compass__between"> · </span>
            <span className="compass__where">{caption.where}</span>
          </span>
        </p>
      )}
    </div>
  );
}

function Strip(props: StripProps) {
  // The strip is the only subscriber: a new pose re-renders this leaf, never the shell.
  const pose = useSyncExternalStore(playerPose.subscribe, playerPose.get);
  return pose ? <Band pose={pose} {...props} /> : null;
}

/**
 * The compass strip (W6): a slim band at the top of the plaza that slides as the player turns.
 * Cardinal letters and ticks, a pip for each landmark in view, a round one for the town guide, and
 * the quest's destination marked out, named and measured, with an arrow at the band's edge when it
 * lies behind. One image to assistive technology, described in words; nothing in it takes focus.
 */
export function CompassStrip({ markers, quest, show }: CompassStripProps) {
  return show ? <Strip markers={markers} destination={questDestination(quest)} /> : null;
}
