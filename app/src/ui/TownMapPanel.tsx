import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useEscapeLayer } from "../input/useEscapeLayer";
import { playerPose } from "../player/poseStore";
import type { Marker } from "../scene/marker";
import { shortName } from "../world/compass";
import { LANDMARKS } from "../world/landmarks";
import { questDestination, type QuestState } from "../world/questFlow";
import { tourStopNow, walksStore } from "../world/walkingTourStore";
import { playerMark, townMapOpen, townMapView, type MapDoorInput, type MapLandmark, type MapPlaza, type Projection, type TownMapView } from "../world/townMap";
import { TownMapWalks } from "./TownMapWalks";
import "./TownMapPanel.css";

/** The menu entry (features/townMapPanel.tsx); focus goes back to it when the map closes. */
export const TOWN_MAP_OPENER_ID = "town-map-open";

const MARKER_R = 8;
const DOOR_R = 3.2;
/** The north arrow sits in the top right corner of the drawing, this far in from its edges. */
const NORTH_INSET = 17;

export interface TownMapProps {
  /** In the square, past the gate. Never on the first untouched frame: the map is closed until asked for. */
  show: boolean;
  plaza: MapPlaza | null;
  markers: readonly Marker[];
  quest: QuestState | null;
  /** The open doors of the house directory; their labels are the merchants' own names. */
  doors: readonly MapDoorInput[];
}

/** "You are here": the only part that follows the pose (ten times a second at most, player/poseStore.ts). */
function PlayerDot({ projection }: { projection: Projection }) {
  const pose = useSyncExternalStore(playerPose.subscribe, playerPose.get);
  if (!pose) return null;
  const mark = playerMark(projection, pose);
  return (
    <g className={mark.inside ? "townmap__player" : "townmap__player townmap__player--off"} data-testid="town-map-player"
      data-x={mark.x.toFixed(2)} data-y={mark.y.toFixed(2)} data-heading={mark.heading}
      transform={`translate(${mark.x.toFixed(2)} ${mark.y.toFixed(2)}) rotate(${mark.heading})`}>
      <path className="townmap__wedge" d="M0 -13 L5.5 -3 L-5.5 -3 Z" />
      <circle className="townmap__dot" r={4.5} />
    </g>
  );
}

function NorthArrow({ x }: { x: number }) {
  return (
    <g className="townmap__north" data-testid="town-map-north" transform={`translate(${x} ${NORTH_INSET})`}>
      <circle r={12} />
      <path d="M0 -9 L4 -1 L-4 -1 Z" />
      <text y={8} textAnchor="middle">N</text>
    </g>
  );
}

function LandmarkMark({ landmark, selected, onSelect }: { landmark: MapLandmark; selected: boolean; onSelect: (id: string) => void }) {
  const state = [landmark.destination ? "is-destination" : "", landmark.tourStop ? "is-tour-stop" : "", selected ? "is-selected" : ""].filter(Boolean).join(" ");
  return (
    <g className={`townmap__marker ${state}`.trim()} data-testid="town-map-marker" data-landmark={landmark.id}
      data-destination={landmark.destination || undefined} data-tour-stop={landmark.tourStop || undefined} transform={`translate(${landmark.x.toFixed(2)} ${landmark.y.toFixed(2)})`}
      onClick={() => onSelect(landmark.id)}>
      {landmark.destination && <circle className="townmap__ring" r={MARKER_R + 3.5} />}
      {landmark.tourStop && <circle className="townmap__ring townmap__ring--tour" r={MARKER_R + (landmark.destination ? 7 : 3.5)} />}
      <circle className="townmap__pin" r={MARKER_R} />
      <text y={3.3} textAnchor="middle">{landmark.number}</text>
    </g>
  );
}

function Drawing({ view, selected, onSelect }: { view: TownMapView; selected: string | null; onSelect: (id: string) => void }) {
  const svgTitleId = useId();
  const svgDescId = useId();
  const { ground, fountain } = view;
  return (
    <svg className="townmap__svg" viewBox={`0 0 ${view.width} ${view.height.toFixed(2)}`} role="img" aria-labelledby={`${svgTitleId} ${svgDescId}`}
      data-testid="town-map-svg" data-scale={view.projection.scale}>
      <title id={svgTitleId}>Map of Fountain Square and its street</title>
      <desc id={svgDescId}>{view.description}</desc>
      <rect className="townmap__ground" x={ground.x} y={ground.y} width={ground.width} height={ground.height} rx={3} />
      {view.obstacles.map((o, i) => <rect key={i} className="townmap__obstacle" x={o.x.toFixed(2)} y={o.y.toFixed(2)} width={o.width.toFixed(2)} height={o.height.toFixed(2)} />)}
      <circle className="townmap__fountain" cx={fountain.x} cy={fountain.y} r={fountain.r} />
      {view.doors.map((d) => (
        <rect key={d.id} className="townmap__door" data-testid="town-map-door" x={-DOOR_R} y={-DOOR_R} width={DOOR_R * 2} height={DOOR_R * 2}
          transform={`translate(${d.x.toFixed(2)} ${d.y.toFixed(2)}) rotate(45)`} />
      ))}
      {view.landmarks.map((l) => <LandmarkMark key={l.id} landmark={l} selected={selected === l.id} onSelect={onSelect} />)}
      <NorthArrow x={view.width - NORTH_INSET} />
      <PlayerDot projection={view.projection} />
    </svg>
  );
}

/** The landmarks as buttons: what the drawing shows, for a keyboard and a screen reader. */
function Places({ view, selected, onSelect }: { view: TownMapView; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <ol className="townmap__places" aria-label="Landmarks">
      {view.landmarks.map((l) => (
        <li key={l.id}>
          <button
            type="button" className={["townmap__place", l.destination ? "is-destination" : "", l.tourStop ? "is-tour-stop" : ""].filter(Boolean).join(" ")} aria-pressed={selected === l.id}
            data-landmark={l.id} onClick={() => onSelect(l.id)}>
            <span className="townmap__number">{l.number}</span>{shortName(l.name)}
          </button>
        </li>
      ))}
    </ol>
  );
}

function Legend({ view, selected }: { view: TownMapView; selected: MapLandmark | null }) {
  return (
    <>
      <p className="townmap__detail" role="status" data-testid="town-map-detail">
        {selected ? <><strong>{selected.name}.</strong> {selected.hint}</> : "Choose a numbered place to hear what to look for."}
      </p>
      {view.destination && (
        <p className="townmap__quest" data-testid="town-map-quest">The quest leads to {view.destination.name}, ringed in gold.</p>
      )}
      {view.tourStop && (
        <p className="townmap__quest" data-testid="town-map-tour-stop">Your walk goes on to {view.tourStop.name}, ringed in dashed teal.</p>
      )}
      {view.doors.length > 0 && (
        <p className="townmap__doors" data-testid="town-map-doors">
          Open doors (diamonds):{" "}
          {view.doors.map((d, i) => <span key={d.id}>{i > 0 && ", "}{d.label}</span>)}
        </p>
      )}
    </>
  );
}

type PanelProps = Omit<TownMapProps, "show"> & { onClose: () => void };

/**
 * The town map (M): the square from above, north at the top as on the compass strip, with the
 * landmarks numbered, the open doors, the quest's next place and where the player stands and
 * faces. A side panel like the District guide: walking stays active and Esc closes it first.
 */
function TownMapPanel({ plaza, markers, quest, doors, onClose }: PanelProps) {
  const destination = questDestination(quest);
  const tourStop = useSyncExternalStore(walksStore.subscribe, tourStopNow);
  const view = useMemo(
    () => townMapView({ plaza, landmarks: LANDMARKS, markers, doors, destination, tourStop }),
    [plaza, markers, doors, destination, tourStop],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  useEscapeLayer(true, onClose);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  // The map is the side column's first row, and the column scrolls: opened from an entry further down, it is brought into view.
  useEffect(() => {
    title.current?.closest(".townmap")?.scrollIntoView({ block: "nearest" });
  }, []);
  const select = (id: string) => setSelectedId((prev) => (prev === id ? null : id));
  const selected = view?.landmarks.find((l) => l.id === selectedId) ?? null;

  return (
    <section className="panel townmap" aria-labelledby={titleId} data-testid="town-map">
      <header className="panel__head">
        <h2 id={titleId} ref={title} tabIndex={-1} className="townmap__title">Town map</h2>
        <button type="button" className="townmap__close" onClick={onClose} aria-label="Close map">Close</button>
      </header>
      {view === null ? (
        <p className="townmap__detail" role="status">The map is still being drawn. It appears once the square has loaded.</p>
      ) : (
        <>
          <Drawing view={view} selected={selected?.id ?? null} onSelect={select} />
          <Places view={view} selected={selected?.id ?? null} onSelect={select} />
          <Legend view={view} selected={selected} />
          <TownMapWalks markers={markers} />
        </>
      )}
      <p className="townmap__hint">Press M to toggle · Esc to close · walking stays active</p>
    </section>
  );
}

/** Focus goes back to the menu entry when the map closes with focus left nowhere. */
function useReturnFocus(open: boolean) {
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (closed && (!document.activeElement || document.activeElement === document.body)) document.getElementById(TOWN_MAP_OPENER_ID)?.focus();
  }, [open]);
}

/** The map when it is open and may show; closed for good whenever the player is not in the square. */
export function TownMap({ show, ...panel }: TownMapProps) {
  const open = useSyncExternalStore(townMapOpen.subscribe, townMapOpen.get);
  useEffect(() => {
    if (!show) townMapOpen.set(false);
  }, [show, open]);
  useReturnFocus(show && open);
  return show && open ? <TownMapPanel {...panel} onClose={() => townMapOpen.set(false)} /> : null;
}
