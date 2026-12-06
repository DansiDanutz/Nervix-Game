import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Marker } from "./scene/marker";
import { Hud } from "./ui/Hud";
import { GuidePanel } from "./ui/GuidePanel";
import { CompassStrip } from "./ui/CompassStrip";
import { TownMap } from "./ui/TownMapPanel";
import { TourCard } from "./ui/TourCard";
import { landmarkFootprints } from "./scene/landmarkFootprints";
import { landmarkMarkers } from "./world/landmarks";
import { sealAt } from "./world/questFlow";
import { useQuestFlow } from "./shell/useQuestFlow";
import { useJournal } from "./shell/useJournal";
import { usePlaque } from "./shell/usePlaque";
import { useTally } from "./shell/useTally";
import { useExplorerFirstWatch } from "./shell/useExplorerFirstWatch";
import { useWalkingTour } from "./shell/useWalkingTour";
import { JournalNotice } from "./ui/JournalNotice";
import { ExplorerFirstToast } from "./ui/ExplorerFirstToast";
import { GuidePointer } from "./ui/GuidePointer";
import { useGuidePointer } from "./shell/useGuidePointer";
import { TownGuideCard } from "./ui/TownGuideCard";
import { AccessGate } from "./ui/AccessGate";
import { InteriorCatalog } from "./ui/InteriorCatalog";
import { TouchControls } from "./ui/TouchControls";
import { PanelHost, type SideMenuCommand } from "./ui/PanelHost";
import { InteriorPanelHost } from "./ui/InteriorPanelHost";
import { PlayerChat } from "./ui/PlayerChat";
import { EmoteBar } from "./ui/EmoteBar";
import { arrival, loadSliceLayout, streetSpawn, type Anchor, type SliceLayout } from "./scene/slice";
import { resolveDistrict } from "./scene/districts";
import { missingArrivalMessage } from "./scene/arrivalMissing";
import { usePresence } from "./net/presence";
import { useEmoteKey } from "./net/presenceEmoteStore";
import { api, ApiError, type Session } from "./net/api";
import { PLAZA, VENUE_LABEL, placeKey, placeStore, resetPlace, type Place } from "./world/place";
import { usePlace } from "./world/usePlace";
import { destinationOf, targetAt, type Target } from "./world/targets";
import { occupiedSeats, SEAT_SPEC, type Seat } from "./world/seats";
import { useTableSession } from "./world/useTableSession";
import {
  bootResume, clearSeatPending, markSeatPending, readSeatReturn, resumeFromSearch, seatPending, seatReturn, writeSeatReturn,
  type SeatReturn,
} from "./world/returnPoint";
import { actionLabelOf, activationOf, sitDown } from "./world/seatActivation";
import { casinoAdmission, SEAT_REFUSAL, seatAllowed } from "./scene/receptionDesk";
import { TableOverlay } from "./ui/TableOverlay";
import { MarketSeatCard } from "./ui/MarketSeatCard";
import { MARKET_ROOM, occupiedMarketSeats } from "./world/marketRoom";
import { useMarketSeat } from "./world/useMarketSeat";
import { MARKET_PANEL_ID } from "./features/marketPanel";
import { sidePanels } from "./features/sidePanels";
import type { ShellContext } from "./features/panelContext";
import { useHintsSettled } from "./shell/useHintsSettled";
import { useWorldSession } from "./shell/useWorldSession";
import { useWorldKeys } from "./shell/useWorldKeys";
import { HintStack } from "./shell/HintStack";
import { A11yLayer } from "./ui/LiveRegion";
import { useWorldDirectory } from "./world/useWorldDirectory";
import { useDeepLink } from "./features/discovery/useDeepLink";
import { houseSnapshot } from "./world/useHouseSnapshot";
import { ProfileCard } from "./ui/ProfileCard";
import { useProfilePrompt } from "./profile/useProfilePrompt";
import { canEnterBusinesses, needsProfile, resolvePostSignInDoor, showsNameChip } from "./profile/access";
import { NameChip } from "./ui/NameChip";
import { RepoBadge } from "./ui/RepoBadge";
import { PostcardMode } from "./ui/PostcardMode";
import { usePostcardMode } from "./ui/usePostcardMode";
import { ArrivalLoader } from "./loading/ArrivalLoader";
import { arrivalGlbUrl, downloadSettled, markArrivalFailed, markArrivalPrepared, startArrivalLoad, useArrivalLoad } from "./loading/arrivalStore";
import { useQuality } from "./render/qualityStore";

const loadSceneView = () => import("./scene/SceneView");
const SceneView = lazy(loadSceneView);
const ArrivalPreload = lazy(() => import("./loading/ArrivalPreload"));

/** Walking this far from the arrival spawn ends the arrival shot (quest card and name chip appear). */
const EXPLORE_DISTANCE = 1.0;
const SIGN_IN_REQUIRED = "Sign in to step inside businesses.";
const SEAT_TAKEN = "That seat is taken.";
const SEAT_HOLD_FAILED = "Could not hold that seat. Try again in a moment.";
const OPENPOKER: Place = Object.freeze({ kind: "venue", id: "openpoker" });
const NO_SESSION: Session = { userId: "", displayName: "", role: "player", demo: true };
/** No points of interest: inside a house or the salon, and on a plaza with no arrival square. */
const NO_MARKERS: Marker[] = [];

export function App() {
  const [entered, setEntered] = useState(false);
  const profile = useProfilePrompt();
  const { session, setSession, propertyId, status, quest, setQuest } = useWorldSession(entered, () => {
    setEntered(true);
    void profile.checkAfterSignIn();
  });
  const arrivalLoad = useArrivalLoad();
  const [nearby, setNearby] = useState<Marker | null>(null);
  const [fps, setFps] = useState(0);
  const quality = useQuality();
  const params = new URLSearchParams(window.location.search);
  // FPS and presence diagnostics are for developers only: ?debug=1.
  const debug = params.get("debug") === "1";
  // ?district=<id>: resolved once per mount; a bad id falls back to the default with a notice.
  const [{ district, notice: districtNotice }] = useState(() => resolveDistrict(params));
  const [exploring, setExploring] = useState(false);
  const [questPinned, setQuestPinned] = useState<boolean | null>(null);
  const questOpen = questPinned ?? exploring;
  const [showGuide, setShowGuide] = useState(false);
  // W1: the district's landmarks, placed from the slice layout and the loaded square (world/landmarks.ts).
  const footprints = useSyncExternalStore(landmarkFootprints.subscribe, landmarkFootprints.get);
  const position = useRef({ x: 0, z: 0 });
  const getPosition = useCallback(() => position.current, []);
  // ?resume=seat asks the account, even when this browser has no copy of the seat.
  const boot = useRef<ReturnType<typeof bootResume> | undefined>(undefined);
  if (boot.current === undefined) {
    try {
      boot.current = bootResume(window.location.search, window.localStorage);
    } catch {
      let asked = false;
      try { asked = resumeFromSearch(window.location.search); } catch { asked = false; }
      boot.current = { asked, pose: null };
    }
  }
  useState(() => {
    if (boot.current?.pose) placeStore.set(OPENPOKER);
    else resetPlace();
  });
  const place = usePlace();
  const hintsSettled = useHintsSettled(entered, placeKey(place));
  const [layout, setLayout] = useState<SliceLayout | null>(null);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [spawn, setSpawn] = useState<Anchor>(boot.current?.pose ?? district.spawn);
  const [heldSeat, setHeldSeat] = useState<string | null>(null);
  const [serverSeats, setServerSeats] = useState<ReadonlySet<string>>(new Set());
  const [nearTarget, setTarget] = useState<Target | null>(null);
  const [teleport, setTeleport] = useState<{ x: number; z: number; key: number; yaw?: number } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [deskNotice, setDeskNotice] = useState<string | null>(null);
  const [menuCommand, setMenuCommand] = useState<SideMenuCommand | null>(null);
  const pendingDoorRef = useRef<Place | null>(null);
  const openAccountPanel = useCallback(() => {
    setMenuCommand((prev) => ({ open: true, panelId: "account", key: (prev?.key ?? 0) + 1 }));
  }, []);
  // The Market Corner's tips: its screen, E at its seats and the seated card open the side panel.
  const openMarketPanel = useCallback(() => {
    setMenuCommand((prev) => ({ open: true, panelId: MARKET_PANEL_ID, key: (prev?.key ?? 0) + 1 }));
  }, []);
  const [arrivalError, setArrivalError] = useState<string | null>(null);
  const interior = place.kind === "house" ? place.door : null;
  const directory = useWorldDirectory(layout, entered);
  const { players, status: presence, sendMove } = usePresence({
    userId: session?.userId ?? "guest",
    name: session?.displayName ?? "Traveler",
    district: district.presence,
    enabled: entered,
  });
  // sendMove is a new function each render; the ref keeps sitAt (and the key handlers) stable.
  const sendMoveRef = useRef(sendMove);
  sendMoveRef.current = sendMove;
  // Presence is place-scoped: in the casino, or on the square at the Market Corner, these are the players who may hold a seat.
  const occupied = useMemo(() => {
    const taken = new Set([...occupiedSeats(SEAT_SPEC, players), ...occupiedMarketSeats(MARKET_ROOM, players), ...serverSeats]);
    if (heldSeat) taken.delete(heldSeat);
    return taken;
  }, [players, serverSeats, heldSeat]);

  useEffect(() => {
    loadSliceLayout({ base: district.base, district: district.id })
      .then((l) => {
        setLayout(l);
        // Arrive where the Blender camera study put the street spawn, when exported.
        if (!boot.current?.pose) setSpawn(streetSpawn(l, district.spawn));
      })
      .catch((e: Error) => setLayoutError(e.message));
  }, [district]);

  useEffect(() => {
    if (!entered) return;
    // Defer 3D code, Three.js loading manager, and GLB downloads until the player enters.
    void import("./loading/watchLoadingManager").then((m) => m.watchLoadingManager()).catch(() => undefined);
    void loadSceneView();
    if (layout?.plaza) startArrivalLoad(arrivalGlbUrl(district.base, layout.plaza));
  }, [entered, district.base, layout]);

  /** What the player can interact with from where they stand. */
  const onPosition = useCallback(
    (x: number, z: number) => {
      position.current = { x, z };
      setTarget(targetAt(place, layout, x, z, directory, occupied));
      if (!exploring && Math.hypot(x - spawn.x, z - spawn.z) > EXPLORE_DISTANCE) setExploring(true);
    },
    [place, layout, exploring, spawn, directory, occupied],
  );

  /** Changes place with no business check: a door that already passed it, or a return into the salon. */
  const moveTo = useCallback((next: Place, at?: Anchor) => {
    if (!layout) return;
    if (next.kind === "plaza") {
      try { clearSeatPending(window.sessionStorage); } catch { /* private mode */ }
    }
    pendingDoorRef.current = null;
    setAuthError(null);
    setDeskNotice(null);
    setSpawn(at ?? arrival(next, place, layout));
    setTeleport(null);
    setTarget(null);
    // Interaction prompts belong to the place being left.
    setNearby(null);
    placeStore.set(next);
  }, [layout, place]);
  // Poker seat: the table app opens in its own window; closing it (or Leave table) stands you back on that seat.
  const table = useTableSession(useCallback((pose: Anchor) => {
    try { clearSeatPending(window.sessionStorage); } catch { /* private mode */ }
    setTeleport((tp) => ({ x: pose.x, z: pose.z, yaw: pose.yaw, key: (tp?.key ?? 0) + 1 }));
  }, []));
  const seatedAt = useMemo(() => SEAT_SPEC.seats.find((s) => s.id === table.seatId) ?? null, [table.seatId]);
  // Presence hears the chair position at once: the controller sends nothing while seated.
  // The tables open only once the hostess's chip check (server-decided) has admitted this player.
  const teleportToSeat = useCallback((s: { x: number; z: number; yaw: number }) => setTeleport((tp) => ({ x: s.x, z: s.z, yaw: s.yaw, key: (tp?.key ?? 0) + 1 })), []);
  const sitAt = useCallback((seat: Seat) => {
    if (!seatAllowed(casinoAdmission.get())) {
      setDeskNotice(SEAT_REFUSAL);
      return;
    }
    const from = { x: position.current.x, z: position.current.z };
    setDeskNotice(null);
    // The window has to open inside this gesture. The server claim follows; a refusal closes it.
    sitDown(seat, {
      sit: table.sit,
      teleport: teleportToSeat,
      sendMove: (x, z) => sendMoveRef.current(x, z),
    });
    void api.claimSeat(seat.id).then(() => {
      const pose = seatReturn(seat);
      try {
        writeSeatReturn(window.localStorage, pose);
        markSeatPending(window.sessionStorage);
      } catch { /* private mode: the account row is the copy that survives */ }
      setHeldSeat(seat.id);
      void api.saveReturn(seat.id).catch(() => undefined);
    }).catch((error: unknown) => {
      table.abandon();
      setHeldSeat(null);
      setTeleport((tp) => ({ x: from.x, z: from.z, key: (tp?.key ?? 0) + 1 }));
      setDeskNotice(error instanceof ApiError && error.code === "seat_taken" ? SEAT_TAKEN : SEAT_HOLD_FAILED);
    });
  }, [table.sit, table.abandon, teleportToSeat]);
  // The Market Corner's seats: the same seated lock, no app window and no chip check (world/useMarketSeat.ts).
  // Server seat list, while in the salon. Our own hold is not "taken" for us.
  useEffect(() => {
    if (place.kind !== "venue") return;
    let stop = false;
    const pull = () => {
      void api.casinoSeats().then((ids) => { if (!stop) setServerSeats(new Set(ids)); }).catch(() => undefined);
    };
    pull();
    const id = window.setInterval(pull, 3000);
    return () => { stop = true; window.clearInterval(id); };
  }, [place.kind]);
  // Heartbeat while the server accepted the seat; leaving releases it.
  useEffect(() => {
    if (!heldSeat) return;
    if (table.seatId !== heldSeat) {
      void api.releaseSeat().catch(() => undefined);
      setHeldSeat(null);
      return;
    }
    const lost = (error: unknown) => {
      if (!(error instanceof ApiError) || (error.code !== "seat_taken" && error.code !== "not_admitted")) return;
      table.abandon();
      setHeldSeat(null);
      setDeskNotice(error.code === "seat_taken" ? SEAT_TAKEN : SEAT_REFUSAL);
    };
    const beat = window.setInterval(() => { void api.claimSeat(heldSeat).catch(lost); }, 20_000);
    return () => window.clearInterval(beat);
  }, [heldSeat, table.seatId, table.abandon]);
  // ?resume=seat asks the account even when this browser has no saved copy.
  useEffect(() => {
    if (!boot.current?.asked || !session?.userId) return;
    let stop = false;
    void api.myReturn().then((pose) => {
      if (stop || !pose) return;
      placeStore.set(OPENPOKER);
      setSpawn({ x: pose.x, z: pose.z, yaw: pose.yaw });
      setTeleport((tp) => ({ x: pose.x, z: pose.z, yaw: pose.yaw, key: (tp?.key ?? 0) + 1 }));
    }).catch(() => undefined);
    return () => { stop = true; };
  }, [session?.userId]);
  // The return URL is one-shot. A later refresh stays wherever the player walked.
  useEffect(() => {
    if (!window.location.search.includes("resume=")) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("resume") !== "seat") return;
    url.searchParams.delete("resume");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);
  // The game tab coming back while a seat is still pending, and we are no longer in the salon.
  useEffect(() => {
    const onFocus = () => {
      let pending = false;
      try { pending = seatPending(window.sessionStorage); } catch { return; }
      if (!pending || placeStore.get().kind === "venue") return;
      let pose: SeatReturn | null = null;
      try { pose = readSeatReturn(window.localStorage); } catch { return; }
      if (!pose) return;
      placeStore.set(OPENPOKER);
      setSpawn({ x: pose.x, z: pose.z, yaw: pose.yaw });
      setTeleport((tp) => ({ x: pose.x, z: pose.z, yaw: pose.yaw, key: (tp?.key ?? 0) + 1 }));
      try { clearSeatPending(window.sessionStorage); } catch { /* private mode */ }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  const market = useMarketSeat(place.kind, { teleport: teleportToSeat, sendMove: (x, z) => sendMoveRef.current(x, z) });
  const seated = table.locked || market.seat !== null;

  const go = useCallback(
    async (next: Place) => {
      if (next.kind !== "plaza") {
        // Entering any business needs a completed profile; the server re-checks every read.
        const me = await api.me().catch(() => null);
        if (!canEnterBusinesses(me?.level)) {
          // An explorer finishes the profile on the spot; the card then continues through this door.
          pendingDoorRef.current = null;
          if (needsProfile(me?.level)) profile.askForDoor(next);
          else {
            pendingDoorRef.current = next;
            setAuthError(SIGN_IN_REQUIRED);
            openAccountPanel();
          }
          return;
        }
      }
      moveTo(next);
    },
    [moveTo, openAccountPanel, profile.askForDoor],
  );
  const { prompt: profilePrompt, named: profileNamed } = profile;
  const onProfileDone = useCallback((displayName: string) => {
    profileNamed();
    setSession((s) => (s ? { ...s, displayName } : s));
    if (profilePrompt?.next) void go(profilePrompt.next);
  }, [profileNamed, setSession, profilePrompt, go]);
  const nameChip = showsNameChip({ needsName: profile.needsName, arrivalShotOver: exploring, cardOpen: profilePrompt !== null });

  const activate = useCallback((t: Target | null) => {
    const action = activationOf(t, seated);
    if (action === "none" || !t) return;
    if (t.kind === "seat") sitAt(t.seat);
    else if (t.kind === "market-seat") market.sit(t.seat);
    else void go(destinationOf(t, place));
  }, [go, place, sitAt, seated, market.sit]);
  // While seated no door, seat or exit is on offer (hints, touch pad, keys, announcements).
  const target = seated ? null : nearTarget;
  const goPlaza = useCallback(() => void go(PLAZA), [go]);
  // M4: /h/<slug> opens that shop once the world is in.
  const deepLinkNotice = useDeepLink(entered && layout !== null, directory, go);
  const toggleGuide = useCallback(() => setShowGuide((v) => !v), []);
  const closeGuide = useCallback(() => setShowGuide(false), []);

  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__nervixPlace = placeKey(place);
  }, [place]);

  const plaza = layout?.plaza ?? null;
  const markers = useMemo(
    // A landmark where a seal waits keeps the prompt over a nearer neighbour (scene/marker.ts nearestMarker).
    () => (plaza && place.kind === "plaza" ? landmarkMarkers(plaza, footprints).map((m) => ({ ...m, wanted: sealAt(quest, m.seal) !== null })) : NO_MARKERS),
    [plaza, place.kind, footprints, quest],
  );
  // A prompt on arrival would change the first untouched frame (AGENTS.md): landmarks speak once the player has moved.
  const landmark = place.kind === "plaza" && exploring ? nearby : null;
  const questFlow = useQuestFlow({ session, quest, nearby: landmark, guideOpen: showGuide && place.kind === "plaza", onQuest: setQuest });
  // W4: the journal keeps the landmark in reach. `landmark`, not `nearby`: the spawn is a landmark, and nothing may be recorded or announced on arrival.
  useJournal({ session, entered, landmark });
  // The traveller's tally, kept in this browser. Fed `exploring`: nothing is walked or announced in the arrival shot.
  useTally({ session, entered, exploring, placeKind: place.kind });
  // Explorer firsts, kept in this browser. Fed `exploring`: a link that lands in a house on arrival is not a door walked through.
  useExplorerFirstWatch({ entered, exploring });
  // Walking tours, started from the town map. Fed `exploring`: no tour starts or speaks in the arrival shot, and none outlasts the square.
  useWalkingTour({ exploring: entered && exploring, placeKind: place.kind, markers });

  // W5: photo mode (P or the menu entry). Its HUD pieces are hidden in CSS (ui/PostcardMode.css), not unmounted.
  const photo = usePostcardMode(entered);
  // Emotes: 1 to 4 press the emote store (net/presenceEmote.ts); nothing at the gate.
  const pressEmoteKey = useEmoteKey(entered);
  // Landmark plaques: read with F or the prompt's button. Fed `landmark` too, so nothing is offered on arrival.
  const plaque = usePlaque({ landmark, exploring, placeKind: place.kind, seated: table.locked, sealWaiting: questFlow.canRecover, photoMode: photo.on });
  // Finding the town guide: one polite line, once, after the first steps (never on the first untouched frame).
  useGuidePointer({ exploring: entered && exploring, atPlaza: place.kind === "plaza", busy: questFlow.canRecover || plaque.open !== null || photo.on || table.locked });
  useWorldKeys({
    session, nearby: landmark, quest, place, target, goPlaza, activate, toggleGuide, closeGuide,
    canRecoverSeal: questFlow.canRecover, recoverSeal: questFlow.recoverSeal,
    seated, leaveTable: table.locked ? table.leave : market.stand,
    marketSeated: market.seat !== null, openMarket: openMarketPanel,
    togglePostcard: photo.toggle,
    emote: pressEmoteKey,
    canReadPlaque: plaque.offer !== null, readPlaque: plaque.toggle,
  });

  const shellCtx = useMemo<ShellContext>(() => ({
    session, propertyId, entered, showGuide, district,
    board: { doors: directory.plazaDoors, loaded: directory.houses !== null, atPlaza: place.kind === "plaza", getPosition, quest },
    openGuide: () => setShowGuide(true),
    onSignedIn: (s) => {
      setSession(s);
      setAuthError(null);
      void api.progress(s.userId).then((r) => setQuest(r.progress));
      const pendingDoor = pendingDoorRef.current;
      pendingDoorRef.current = null;
      void profile.checkAfterSignIn().then((me) => {
        const nextStep = resolvePostSignInDoor(me?.level, pendingDoor);
        if (nextStep.action === "stay") return;
        setMenuCommand((prev) => ({ open: false, key: (prev?.key ?? 0) + 1 }));
        if (nextStep.action === "enter") {
          moveTo(nextStep.door);
        } else if (nextStep.action === "profile") {
          profile.askForDoor(nextStep.door);
        } else {
          pendingDoorRef.current = nextStep.door;
          setAuthError(SIGN_IN_REQUIRED);
        }
      });
    },
  }), [session, propertyId, entered, showGuide, district, directory, place.kind, getPosition, quest, setSession, setQuest, profile.checkAfterSignIn, profile.askForDoor, moveTo]);
  const arrivalExpected = !!layout?.plaza;
  const missingArrival = missingArrivalMessage(layout, district.base);
  // The district notice shares the layout error banner; both are null for the default district.
  const layoutBanner = [districtNotice, layoutError].filter(Boolean).join(" ");

  return (
    <div className={photo.on ? "app is-postcard" : "app"}>
      {/* CT5: always mounted, so the live region exists before the first announcement ("Enter <venue>"). */}
      <A11yLayer place={place} target={target} />
      {!entered && <AccessGate onEnter={() => { setEntered(true); void profile.checkAfterSignIn(); }} />}
      {/* Parses the downloaded square into the loader cache the scene reads, only after entering. */}
      {entered && layout?.plaza && arrivalLoad.phase === "preparing" && <Suspense fallback={null}>
        <ArrivalPreload url={arrivalGlbUrl(district.base, layout.plaza)} onReady={markArrivalPrepared} onError={markArrivalFailed} />
      </Suspense>}
      {/* The scene mounts once the layout is known and the square downloaded, so the first frame is the real arrival. */}
      {entered && (layout || layoutError) && (!arrivalExpected || downloadSettled(arrivalLoad)) && <Suspense fallback={null}>
        <SceneView
          markers={markers}
          onNearby={setNearby}
          onMove={sendMove}
          onFps={setFps}
          players={players}
          selfId={session?.userId ?? ""}
          teleportTo={teleport}
          onPosition={onPosition}
          place={place}
          layout={layout}
          district={district}
          spawn={spawn}
          onEnterHouse={(door) => activate({ kind: "house", door, label: door.label })}
          onEnterVenue={() => activate({ kind: "venue", label: VENUE_LABEL })}
          directory={directory}
          onArrivalError={setArrivalError}
          locked={seated}
          paused={table.paused}
          seated={seatedAt ?? market.seat}
          // The Market Corner waits until the player has started exploring: the first untouched frame is as it was (AGENTS.md).
          onOpenMarket={exploring ? openMarketPanel : undefined}
        />
      </Suspense>}

      <ArrivalLoader active={entered && arrivalExpected && place.kind === "plaza"} />
      {entered && profilePrompt && (
        <ProfileCard key={`${profilePrompt.reason}:${placeKey(profilePrompt.next ?? PLAZA)}`} reason={profilePrompt.reason}
          onDone={onProfileDone} onDismiss={profile.close} />
      )}
      {interior && <InteriorCatalog door={interior} onHouse={houseSnapshot.set} />}
      {entered && <InteriorPanelHost ctx={shellCtx} />}
      {entered && <PlayerChat enterFocuses={target === null && !seated}>
        {/* The emote buttons wait until the player has started exploring: the first untouched frame is as it was (AGENTS.md). */}
        {exploring && !table.locked && <EmoteBar />}
      </PlayerChat>}
      {entered && <HintStack place={place} target={target} settled={hintsSettled} />}
      {entered && <TableOverlay overlay={table.overlay} detail={table.unavailable} onOpen={table.retry} onLeave={table.leave} />}
      {entered && <MarketSeatCard seated={market.seat !== null} onRead={openMarketPanel} onStand={market.stand} />}
      {entered && layoutBanner && <div className="app__notice" role="alert">{layoutBanner}</div>}
      {entered && arrivalError && place.kind === "plaza" && <div className="app__notice" role="alert">{arrivalError}</div>}
      {entered && deepLinkNotice && place.kind === "plaza" && <div className="app__notice" role="status" data-testid="deep-link-notice">{deepLinkNotice}</div>}
      {entered && missingArrival && place.kind === "plaza" && (
        <div className="app__notice" role="alert" data-testid="arrival-missing">{missingArrival}</div>
      )}
      {entered && deskNotice && <div className="app__notice" role="status" data-testid="reception-required-notice">{deskNotice}</div>}
      {entered && authError && (
        <div className="app__notice app__notice--action" role="alert" data-testid="auth-required-notice">
          <span>{authError}</span>
          <button type="button" className="app__notice-btn" onClick={openAccountPanel}>
            Sign in
          </button>
        </div>
      )}
      {/* CT4: always mounted; on a desktop mouse the pad shows only near a door (TouchControls.css). */}
      {entered && <TouchControls interior={target?.kind === "exit"} canEnter={!!target && target.kind !== "exit"}
        actionLabel={actionLabelOf(target)}
        onEnter={() => target && activate(target)} onExit={() => target && activate(target)} />}
      {/* W6: the compass strip. A leaf that follows the player's pose by itself (player/poseStore.ts); never on the first untouched frame. */}
      <CompassStrip markers={markers} quest={quest} show={entered && exploring && place.kind === "plaza"} />
      {/* The walking tour under way, just under the strip that marks its next stop; nothing until one is started. */}
      {entered && <TourCard markers={markers} photoMode={photo.on} />}
      {entered && !interior && <Hud
          session={session ?? NO_SESSION}
          nearby={landmark}
          quest={quest}
          questOpen={questOpen}
          onToggleQuest={() => setQuestPinned(!questOpen)}
          onRecoverSeal={questFlow.recoverSeal}
          notice={questFlow.notice}
          plaque={plaque}
        />}
      {photo.on && <PostcardMode place={place} nearby={nearby} />}
      {entered && place.kind === "plaza" && <JournalNotice />}
      {/* Explorer firsts: an empty live region until the player does something for the first time; in a house too (the door first). */}
      {entered && <ExplorerFirstToast />}
      {entered && place.kind === "plaza" && <GuidePointer />}
      {/* The town guide's tip: drawn only while the player stands at the guide, never on the first untouched frame. */}
      {entered && place.kind === "plaza" && <TownGuideCard />}

      {/* Open-source link: before the side column, so the menu's panels draw over it; hidden inside a house. */}
      {entered && !interior && <RepoBadge variant="corner" liftForPad={!!target} />}

      <div className="app__side" style={!entered || interior ? { display: "none" } : undefined}>
        {debug ? (
          <div className="app__status" role="status" data-testid="debug-status">
            {status === "connected" ? "demo API connected" : status === "connecting" ? "connecting…" : "API offline — blockout only"}
            {" · fps "}{fps || "—"}{` · ${quality.backend ?? "…"} ${quality.tier}`}{" · presence "}
            {presence === "live" ? `live (${players.length})` : presence}
          </div>
        ) : (
          // Players only hear about the connection when something is wrong.
          status === "offline" && <div className="app__status" role="status">API offline — blockout only</div>
        )}
        <PanelHost registry={sidePanels} ctx={shellCtx} menuCommand={menuCommand} />
        {entered && nameChip && place.kind === "plaza" && <NameChip onOpen={profile.askForName} />}
        {/* G toggles the guide even while the menu is closed. */}
        {entered && showGuide && <GuidePanel markers={markers} quest={quest} getPosition={getPosition} onClose={() => setShowGuide(false)} />}
        {/* M or its menu entry opens the town map; closed (and unmounted) until then. */}
        <TownMap show={entered && place.kind === "plaza" && !photo.on} plaza={plaza} markers={markers} quest={quest} doors={directory.plazaDoors} />
      </div>
    </div>
  );
}
