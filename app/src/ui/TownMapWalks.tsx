import { useId, useSyncExternalStore } from "react";
import type { Marker } from "../scene/marker";
import { WALKING_TOURS, walksStore } from "../world/walkingTourStore";
import { tourRows, type TourRow } from "../world/walkingTours";

function Walk({ row }: { row: TourRow }) {
  const verb = row.active ? "End walk" : row.walked ? "Walk again" : "Start";
  const press = () => {
    if (row.active) walksStore.dispatch({ type: "end" });
    else if (row.canStart) walksStore.dispatch({ type: "start", tourId: row.id });
  };
  return (
    <li className={row.active ? "townmap__walk is-active" : "townmap__walk"} data-testid="town-map-walk"
      data-tour={row.id} data-walked={row.walked} data-active={row.active}>
      <p className="townmap__walk-head">
        <strong>{row.title}</strong>
        <span className="townmap__walk-stops" data-testid="town-map-walk-stops">{row.stops}</span>
        {row.walked && <span className="townmap__walk-done" data-testid="town-map-walk-done">Walked</span>}
      </p>
      <p className="townmap__walk-blurb">{row.blurb}</p>
      {/* aria-disabled, not disabled: the button stays where the keyboard can find it, and the line below says why. */}
      <button type="button" className="townmap__walk-start" data-testid="town-map-walk-start" aria-label={`${verb}: ${row.title}`}
        aria-disabled={!row.active && !row.canStart} onClick={press}>
        {verb}
      </button>
    </li>
  );
}

/**
 * The Walks section of the town map: the written walking tours (world/walkingTours.ts), each with
 * its number of stops, a line about it, whether it has been walked, and a button that starts it.
 * Starting closes nothing: the map stays open and the tour card appears beside it.
 */
export function TownMapWalks({ markers }: { markers: readonly Marker[] }) {
  const state = useSyncExternalStore(walksStore.subscribe, walksStore.get);
  const headingId = useId();
  const rows = tourRows(state, WALKING_TOURS, markers);
  const waiting = !state.active && rows.some((r) => !r.canStart);
  return (
    <section className="townmap__walks" aria-labelledby={headingId} data-testid="town-map-walks">
      <h3 id={headingId} className="townmap__walks-title">Walks</h3>
      <ul className="townmap__walk-list" role="list">
        {rows.map((row) => <Walk key={row.id} row={row} />)}
      </ul>
      {waiting && <p className="townmap__hint" data-testid="town-map-walks-wait">Take a few steps first: a walk can start once you have set out across the square.</p>}
    </section>
  );
}
