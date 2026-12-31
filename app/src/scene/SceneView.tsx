import { Suspense, lazy, useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ACESFilmicToneMapping, AgXToneMapping, CustomToneMapping, NeutralToneMapping, SRGBColorSpace, type ToneMapping } from "three";
import { createRenderer } from "../render/createRenderer";
import { isNodeRenderer } from "../render/nodeKit";
import { QualityGovernor } from "../render/QualityGovernor";
import { useQuality } from "../render/qualityStore";
import type { Marker } from "./marker";
import { PlayerController } from "../player/PlayerController";
import { roomWalls } from "../player/cameraRig";
import { plazaCameraBlockers } from "../player/cameraBlockers";
import { useMyPreset } from "../player/useMyPreset";
import { RemoteCrowd } from "../world3d/RemoteCrowd";
import { ChatBubbles } from "../world3d/ChatBubbles";
import { MerchantHouses } from "../world3d/MerchantHouse";
import { MerchantNpcs } from "../world3d/MerchantNpcs";
import { directoryHouse, type WorldDirectory } from "../world/useWorldDirectory";
import { PerfMeter } from "./PerfMeter";
import { DevRaycast } from "./DevRaycast";
import { DevCamera } from "./devCamera";
import { HouseDoors, type HouseDoor } from "./HouseDoors";
import { InteriorRoom } from "./InteriorRoom";
import { FacadeModel, SalonScene } from "./OpenPokerScene";
import { SALON_FILL, salonCameraBlockers } from "./salonLook";
import { ArrivalBoundary, ArrivalLighting, ArrivalProbe, ArrivalSquare } from "./ArrivalSquare";
import { ArrivalAmbientOcclusion } from "./ArrivalAmbientOcclusion";
import { arrivalCompile, canvasFrameloop } from "./arrivalCompile";
import { Pedestrians } from "./Pedestrians";
import { TownGuide } from "./TownGuide";
import { MarketScreen } from "./MarketScreen";
import { SealBeacons } from "./SealBeacons";
import { ContactShadowSun } from "./ContactShadow";
import { arrivalRig } from "./arrivalLighting";
import { sunDirection } from "./fountainWater";
import type { Anchor, Place, PlazaLayout, PlazaLighting, SliceLayout } from "./slice";
import { isDefaultDistrict, type District } from "./districts";
import { arrivalView, type ToneMappingName } from "./postFx";
import { installAgxPunchy } from "./agxToneMapping";
import type { RemotePlayer } from "../net/presence";
import { groundYAt } from "../player/groundHeight";
import { raisedFloor, squareRequested } from "../square/squareFacts";

/** DEV only: ?view=square draws the round square's walkable first version instead of the live square. */
const SquareWorld = import.meta.env.DEV && squareRequested(window.location.search) ? lazy(() => import("../square/SquareWorld")) : null;

export interface SceneProps {
  markers: Marker[];
  onNearby: (m: Marker | null) => void;
  onMove: (x: number, z: number) => void;
  onFps: (fps: number) => void;
  players: RemotePlayer[];
  selfId: string;
  teleportTo?: { x: number; z: number; key: number; yaw?: number } | null;
  onPosition?: (x: number, z: number) => void;
  place: Place;
  layout: SliceLayout | null;
  /** District whose asset folder holds the layout's GLBs (App's ?district=). */
  district: District;
  spawn: Anchor;
  onEnterHouse: (door: HouseDoor) => void;
  onEnterVenue: () => void;
  /** World house directory joined with this layout's doors and plots (useWorldDirectory). */
  directory: WorldDirectory;
  /** The arrival GLB failed to load; the plaza then draws no world and App shows the error. */
  onArrivalError?: (message: string) => void;
  /** Seated at a casino poker table: no walking, looking or door keys. */
  locked?: boolean;
  /** The table app window is open: draw on demand only. */
  paused?: boolean;
  /** The seat the avatar sits on (lowered onto the chair, facing the table), or null when standing. */
  seated?: { yaw: number } | null;
  /** Opens the Market Corner's tips: a click on the corner's big screen from within reach. */
  onOpenMarket?: () => void;
}

const ROOM_BOUNDS = { minX: -5.6, maxX: 5.6, minZ: -4.2, maxZ: 4.2 };
/** The house room's walls stop the camera boom (CT5 pull-in); the plaza uses its collision boxes, the salon its boxes and walls. */
const ROOM_WALLS = roomWalls(ROOM_BOUNDS);
/** Walk bounds and far plane for a plaza with no arrival square (missing or failed: an error state). */
const NO_ARRIVAL_BOUNDS = 38;
const MIN_FAR = 220;
/** Blender renders the slice with the AgX view transform; matching it keeps saturated paints from going orange. */
const BLENDER_VIEW = { toneMapping: AgXToneMapping, toneMappingExposure: 1.15, outputColorSpace: SRGBColorSpace } as const;
/** three constants for the manifest/postFx view names. */
const TONE_MAPPING: Record<ToneMappingName, ToneMapping> = { aces: ACESFilmicToneMapping, agx: AgXToneMapping, neutral: NeutralToneMapping };

/**
 * Arrival view transform: ACES filmic with sRGB output by default (postFx.ts); the manifest's
 * lighting.view overrides it to match the view the Blender bake was graded under. AgX with the
 * Punchy look (Blender's render setting) runs as three's CustomToneMapping (agxToneMapping.ts).
 */
function arrivalGl(lighting: PlazaLighting) {
  const view = arrivalView(lighting.view);
  const punchy = view.look === "punchy" && installAgxPunchy();
  const toneMapping = punchy ? CustomToneMapping : TONE_MAPPING[view.toneMapping];
  return { toneMapping, toneMappingExposure: view.exposure, outputColorSpace: SRGBColorSpace } as const;
}

type GlView = ReturnType<typeof arrivalGl> | typeof BLENDER_VIEW;

/**
 * Applies the place's view transform on the live renderer before any effect (the AO composer reads
 * it). The renderer comes from an async factory (createRenderer.ts), so R3F never applies gl props
 * itself; this is the one place that does. WebGPU has no CustomToneMapping hook: its arrival post
 * pipeline applies AgX - Punchy itself, and plain AgX stands in for anything drawn outside it.
 * DEV: window.__nervixView reports what is actually in use, for the capture step.
 */
function RendererView({ view }: { view: GlView }) {
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => {
    gl.toneMapping = view.toneMapping === CustomToneMapping && isNodeRenderer(gl) ? AgXToneMapping : view.toneMapping;
    gl.toneMappingExposure = view.toneMappingExposure;
    gl.outputColorSpace = view.outputColorSpace;
    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__nervixView = { toneMapping: gl.toneMapping, exposure: gl.toneMappingExposure, custom: gl.toneMapping === CustomToneMapping };
    }
  }, [gl, view]);
  return null;
}

/**
 * Runtime K2 houses and their AI representatives on street plots (B4, C8). Plots Blender already
 * built are skipped, and so are plots on the spawn-to-fountain sightline (useWorldDirectory).
 * The B2 plots all sit on facades Blender modelled, so today this draws no K2 house and places no
 * NPC; a plot exported with built: false gets both. The NPC list still reaches its DEV hook.
 */
function StreetHouses({ directory }: { directory: WorldDirectory }) {
  if (!directory.houses) return null;
  return (
    <>
      <MerchantHouses houses={directory.houses} plots={directory.streetPlots} builtPlotIds={directory.builtPlotIds} />
      <MerchantNpcs houses={directory.houses} plots={directory.streetPlots.filter((p) => !directory.builtPlotIds.has(p.id))} />
    </>
  );
}

/** The plaza is the Blender arrival square (runtime_layout.plaza); there is no other plaza scene. */
function PlazaWorld({ props, plaza, far, onArrivalFailed }: { props: SceneProps; plaza: PlazaLayout; far: number; onArrivalFailed: (message: string) => void }) {
  const { layout, district } = props;
  // Follow-up: OpenPoker's facade and salon GLBs are hardcoded to /slice/; drawn only in the default district for now.
  const openPoker = isDefaultDistrict(district);
  return (
    <>
      {!SquareWorld && <ArrivalLighting lighting={plaza.lighting} far={far} bounds={plaza.bounds} />}
      <ArrivalAmbientOcclusion lighting={plaza.lighting} />
      <ArrivalBoundary onError={onArrivalFailed}>
        <Suspense fallback={null}>
          {SquareWorld ? <SquareWorld plaza={plaza} base={district.base} /> : <ArrivalSquare plaza={plaza} base={district.base} />}
        </Suspense>
      </ArrivalBoundary>
      {!SquareWorld && (
        <>
          <Pedestrians plaza={plaza} />
          <TownGuide plaza={plaza} />
        </>
      )}
      {/* The Market Corner (world/marketRoom.ts): mounts only after the square is drawn, behind the arrival camera. */}
      {props.onOpenMarket && <MarketScreen onOpen={props.onOpenMarket} />}
      <SealBeacons markers={props.markers} toward={plaza.fountain} />
      {layout && openPoker && (
        <Suspense fallback={null}>
          <FacadeModel door={layout.facadeDoor} drawn={!plaza.ownCasino} onClickDoor={props.onEnterVenue} />
        </Suspense>
      )}
      <HouseDoors doors={[...props.directory.plazaDoors]} onDoorClick={props.onEnterHouse} blockout={false} />
      <StreetHouses directory={props.directory} />
      {import.meta.env.DEV && <ArrivalProbe fountain={plaza.fountain} />}
    </>
  );
}

/**
 * DEV only: window.__nervixScene always names the scene that is rendering. Written from the frame
 * loop, not just Canvas onCreated: a canvas torn down and re-created (a new place, StrictMode)
 * leaves a dead root whose scene stops updating, and only the live root renders frames.
 */
function DevSceneHook() {
  useFrame(({ scene, camera }) => {
    const hook = (window as unknown as { __nervixScene?: { scene: unknown; camera: unknown } }).__nervixScene;
    if (hook?.scene !== scene || hook.camera !== camera) Object.assign(window, { __nervixScene: { scene, camera } });
  });
  return null;
}

/** Applies the tier's draw distance to the place's far plane. */
function CameraFar({ far }: { far: number }) {
  const camera = useThree((s) => s.camera);
  useLayoutEffect(() => {
    const perspective = camera as typeof camera & { far: number };
    perspective.far = far;
    camera.updateProjectionMatrix();
  }, [camera, far]);
  return null;
}

/** The 3D view is loaded lazily so the interface paints before three.js. */
export default function SceneView(props: SceneProps) {
  const { place, layout, onArrivalError } = props;
  const [arrivalFailed, setArrivalFailed] = useState(false);
  const onArrivalFailed = useCallback(
    (message: string) => {
      setArrivalFailed(true);
      onArrivalError?.(message);
    },
    [onArrivalError],
  );
  const key = place.kind === "house" ? `house:${place.door.id}` : place.kind;
  const plaza = place.kind === "plaza";
  const venue = place.kind === "venue" && layout;
  const arrival = plaza && !arrivalFailed ? layout?.plaza ?? null : null;
  const plazaBounds = layout?.plaza?.bounds ?? NO_ARRIVAL_BOUNDS;
  const bounds = place.kind === "house" ? ROOM_BOUNDS : venue ? layout.salon.bounds : plazaBounds;
  const obstacles = venue ? layout.salon.obstacles : plaza ? layout?.plaza?.obstacles ?? [] : [];
  // CT5: low plaza boxes (fountain basin, posts, benches) never pull the boom in; only walls do.
  const plazaLayout = plaza ? layout?.plaza ?? null : null;
  const cameraBlockers = useMemo(
    () => {
      if (place.kind === "house") return ROOM_WALLS;
      if (plazaLayout) return plazaCameraBlockers(plazaLayout.obstacles, plazaLayout.fountain);
      return venue ? salonCameraBlockers(obstacles, roomWalls(layout.salon.bounds)) : obstacles;
    },
    [place.kind, plazaLayout, obstacles, venue, layout],
  );
  const floors = plazaLayout?.floors;
  const ownCasino = plazaLayout?.ownCasino;
  const groundAt = useMemo(() => floors && ((x: number, z: number) => Math.max(ownCasino ? 0 : groundYAt("plaza", x, z), raisedFloor(floors, x, z))), [floors, ownCasino]);
  const arrivalLighting = arrival?.lighting;
  const glView = useMemo(() => (arrivalLighting ? arrivalGl(arrivalLighting) : venue ? BLENDER_VIEW : undefined), [arrivalLighting, venue]);
  const far = arrival ? Math.max(MIN_FAR, arrival.lighting.fog.far * 1.5) : MIN_FAR;
  // Figures on the baked square lay their own cast shadows (ContactShadow); other places use shadow maps.
  const shadowSun = useMemo(() => (arrivalLighting ? sunDirection(arrivalRig(arrivalLighting).sun.position) : null), [arrivalLighting]);
  const preset = useMyPreset(props.selfId);
  const quality = useQuality();
  const cameraFar = far * quality.settings.drawDistance;
  // While the scene's pipelines compile the loop runs on demand, so the compile gets the frame time (arrivalCompile.ts).
  const compiling = useSyncExternalStore(arrivalCompile.subscribe, arrivalCompile.active);

  return (
    <Canvas
      key={key}
      frameloop={canvasFrameloop(!!props.paused, compiling)}
      // CT4: a touch drag on the world looks around; the browser never scrolls or zooms the page.
      style={{ touchAction: "none" }}
      // PCF shadow maps for every place (three r180+ removed PCFSoftShadowMap; PCF is filtered).
      shadows="percentage"
      dpr={[1, quality.settings.maxDpr]}
      // WebGPU when the browser has a hardware adapter, else WebGL (createRenderer.ts).
      gl={createRenderer}
      onCreated={({ gl, scene, camera }) => {
        if (import.meta.env.DEV) Object.assign(window, { __nervix: gl, __nervixScene: { scene, camera } });
      }}
      camera={{ position: [props.spawn.x, 3, props.spawn.z + 4], fov: 55, near: 0.1, far }}>
      <ContactShadowSun.Provider value={shadowSun}>
      {/* Interiors, and a plaza with no arrival square (App shows the error), get a plain dark room. */}
      {!arrival && <color attach="background" args={["#2a1d1a"]} />}
      {!arrival && <hemisphereLight intensity={venue ? SALON_FILL.hemisphere : 0.45} color="#ffe9c9" groundColor="#b98f63" />}
      {glView && <RendererView view={glView} />}
      <CameraFar far={cameraFar} />
      <QualityGovernor />
      {arrival && <PlazaWorld props={props} plaza={arrival} far={cameraFar} onArrivalFailed={onArrivalFailed} />}
      {venue && (
        <Suspense fallback={null}>
          {isDefaultDistrict(props.district) && <SalonScene exit={layout.salon.exit} chandeliers={layout.salon.chandeliers} innerDoors={layout.salon.innerDoors} reception={layout.salon.reception} openplayersDoor={layout.salon.openplayersDoor} houseLabel={props.directory.salonDoors[0]?.label ?? null} />}
          <HouseDoors doors={[...props.directory.salonDoors]} onDoorClick={props.onEnterHouse} />
        </Suspense>
      )}
      {place.kind === "house" && (
        <>
          <directionalLight position={[-6, 8, 4]} intensity={1.6} color="#ffd2a1" />
          <InteriorRoom door={place.door} house={directoryHouse(props.directory, place.door.propertyId)} />
        </>
      )}
      {/* Presence is place-scoped: these are the other players (and their chat) in this place only. */}
      <RemoteCrowd players={props.players} />
      <ChatBubbles players={props.players} />
      <PlayerController
        markers={props.markers}
        onNearby={props.onNearby}
        onMove={props.onMove}
        teleportTo={props.teleportTo}
        onPosition={props.onPosition}
        bounds={bounds}
        obstacles={obstacles}
        interior={!plaza}
        placeKind={place.kind}
        spawn={props.spawn}
        groundAt={groundAt}
        preset={preset}
        cameraBlockers={cameraBlockers}
        waitForWorld={!!arrival}
        locked={props.locked}
        seated={props.seated}
      />
      {/* DEV only, after the rig: ?cam=a01 pins the judged A01 pose (blender/scripts/arrival_camera.py). */}
      {/* Follow-up: the A01 pose file lives in /slice/; pinned only in the default district for now. */}
      {import.meta.env.DEV && isDefaultDistrict(props.district) && <DevCamera />}
      <PerfMeter onFps={props.onFps} />
      {/* It looks for the live square's fountain; in the round square that is a costly test of every triangle, for nothing. */}
      {import.meta.env.DEV && !SquareWorld && <DevRaycast />}
      {import.meta.env.DEV && <DevSceneHook />}
      </ContactShadowSun.Provider>
    </Canvas>
  );
}
