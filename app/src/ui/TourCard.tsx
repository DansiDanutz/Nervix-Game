import { useCallback, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { playerPose } from "../player/poseStore";
import type { Marker } from "../scene/marker";
import { LANDMARKS } from "../world/landmarks";
import { TOUR_TOOLS, WALKING_TOURS, walksStore } from "../world/walkingTourStore";
import { tourCardShown, tourCardView, type ActiveTour, type TourWorld } from "../world/walkingTours";
import "./TourCard.css";

const endTour = () => walksStore.dispatch({ type: "end" });
const nextStop = () => walksStore.dispatch({ type: "next" });

/** Whether focus is inside the element, and the handlers that keep track of it. */
function useFocusWithin() {
  const [inside, setInside] = useState(false);
  const onFocus = useCallback(() => setInside(true), []);
  const onBlur = useCallback((event: React.FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setInside(false);
  }, []);
  return { inside, onFocus, onBlur };
}

function Card({ active, markers }: { active: ActiveTour; markers: readonly Marker[] }) {
  // The card follows the pose by itself (about ten times a second): the shell never re-renders for the distance.
  const pose = useSyncExternalStore(playerPose.subscribe, playerPose.get);
  const world = useMemo<TourWorld>(() => ({ tours: WALKING_TOURS, landmarks: LANDMARKS, markers, tools: TOUR_TOOLS }), [markers]);
  const view = tourCardView(active, world, pose);
  const headingId = useId();
  const card = useRef<HTMLElement>(null);
  const focus = useFocusWithin();
  // Esc ends the walk only while the card has focus; otherwise it keeps its usual meaning.
  useEscapeLayer(focus.inside, endTour, () => card.current !== null && card.current.getClientRects().length > 0);
  if (!view) return null;
  return (
    <section ref={card} className="tour-card" aria-labelledby={headingId} data-testid="tour-card"
      data-tour={view.tourId} data-stop={view.stopId} data-phase={view.phase} onFocus={focus.onFocus} onBlur={focus.onBlur}>
      <header className="tour-card__head">
        <p className="tour-card__count" data-testid="tour-count">{view.count} · {view.title}</p>
        <button type="button" className="tour-card__end" data-testid="tour-end" onClick={endTour}>End walk</button>
      </header>
      <h2 id={headingId} className="tour-card__stop" data-testid="tour-stop">{view.stopName}</h2>
      {view.passage && <p className="tour-card__passage" data-testid="tour-passage">{view.passage}</p>}
      {view.closing && <p className="tour-card__closing" data-testid="tour-closing">{view.closing}</p>}
      {view.direction && (
        <p className="tour-card__way" data-testid="tour-direction">
          {view.direction}
          {view.where && <span className="tour-card__where" data-testid="tour-distance">{view.where}</span>}
        </p>
      )}
      {view.action && <button type="button" className="tour-card__next" data-testid="tour-next" onClick={nextStop}>{view.action}</button>}
    </section>
  );
}

/**
 * The walking tour under way: stop n of N, the tour's name, the stop, its passage once the player
 * is there, the way on with the live distance to the next stop, and a closing line at the last.
 * Not a dialog and not a live region: walking stays active, focus is never taken, and each stop is
 * announced once by shell/useWalkingTour.ts. Unmounted in photo mode, so it holds no Esc there;
 * the walk itself lives in the store and carries on.
 */
export function TourCard({ markers, photoMode }: { markers: readonly Marker[]; photoMode: boolean }) {
  const active = useSyncExternalStore(walksStore.subscribe, () => walksStore.get().active);
  return active && tourCardShown(active, photoMode) ? <Card active={active} markers={markers} /> : null;
}
