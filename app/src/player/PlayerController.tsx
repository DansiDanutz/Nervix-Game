import { useCallback, useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Marker } from "../scene/marker";
import { nearestMarker } from "../scene/marker";
import { touch, touchPad, withTouch } from "../net/input";
import { useDragLook } from "../input/useDragLook";
import { bindHeldKeys, EMPTY_KEYS, isTypingTarget, isZoomResetKey } from "../input/keys";
import { bindPinchZoom } from "../input/pinchZoom";
import { bindPointerLockLook } from "../input/pointerLockLook";
import { clipVelocity, driveClock, driveFrom, frameDelta, frameTime, groundSpeed, STILL, targetSpeed, travelStep, turnYaw, type Velocity } from "../input/movement";
import { MAX_SMOOTH_STEP_S } from "../world/locomotion";
import { bindZoom, DEFAULT_ZOOM, lerpZoom } from "../input/zoom";
import { aimSteerAt, bindMouseSteer, halfHorizontalFov, NO_STEER, steerAllowed, steerStep, type SteerState } from "../input/mouseSteer";
import { escapeLayers } from "../input/escapeLayers";
import { scaleLook } from "../ui/controlSettingsModel";
import { controlSettingsStore, useControlSettings, useReducedMotion } from "../ui/useControlSettings";
import { LocalAvatar } from "./LocalAvatar";
import { applyLook, moveVector, PITCH_LIMITS, pulledInCamera, resolveMove, VIEW, type Box, type Look } from "./cameraRig";
import { followPivot, type Pivot } from "./cameraFollow";
import { easeGroundY, groundYAt } from "./groundHeight";
import {
  bindCanvasClick,
  classifyClickWalkHits,
  CLICK_WALK_RING_LIFT,
  CLICK_WALK_RING_NAME,
  shouldCancelClickWalk,
  startClickWalk,
  stepClickWalk,
  type ClickWalkState,
  type ClickWalkTarget,
  type RaycastHitLike,
} from "./clickToMove";
import { playerState } from "./playerState";
import { playerPose } from "./poseStore";
import { arrivalDrawn, holdsWalking } from "../scene/arrivalReady";
import { zoomedRig } from "./zoomRig";
import { viewForAspect } from "./portraitView";

const INTERACT_DISTANCE = 2.6;
const ZOOM_INPUTS = Object.freeze({ isResetKey: isZoomResetKey, bindPinch: bindPinchZoom });
const PLAYER_RADIUS = 0.35;
const LOOK_SENSITIVITY = 0.005;
/** Simulated time skipped at a teleport: past the locomotion smoothing window, so the avatar re-syncs instead of reading the jump as a walk. */
const TELEPORT_RESYNC_MS = 2 * MAX_SMOOTH_STEP_S * 1000;

export interface PlayerControllerProps {
  markers: Marker[];
  onNearby: (m: Marker | null) => void;
  onMove?: (x: number, z: number) => void;
  teleportTo?: { x: number; z: number; key: number; yaw?: number } | null;
  bounds?: number | Box;
  obstacles?: Box[];
  onPosition?: (x: number, z: number) => void;
  interior?: boolean;
  /** Place kind for stair/landing ground elevation (defaults from `interior`). */
  placeKind?: "plaza" | "venue" | "house";
  /** Floor height of a place groundHeight.ts does not know (the DEV corner view); default: by `placeKind`. */
  groundAt?: (x: number, z: number) => number;
  spawn?: { x: number; z: number; yaw?: number };
  /** The player's avatar preset (null: default). */
  preset?: string | null;
  /** Boxes the camera boom must not pass through (collision boxes, room walls); the scene supplies them. */
  cameraBlockers?: readonly Box[];
  /** Hold walking until the place's world has been drawn (the arrival square, arrivalReady.ts). */
  waitForWorld?: boolean;
  /** Seated at a casino poker table: no walking, turning or looking until the player stands up. */
  locked?: boolean;
  /** The seat the avatar sits on (its yaw faces the table), or null when standing. */
  seated?: { yaw: number } | null;
}

/** Look delta (px) after the player's sensitivity and invert-Y settings. */
function settledLook(look: Look, dx: number, dy: number): Look {
  const d = scaleLook(controlSettingsStore.get(), dx, dy);
  return applyLook(look, d.dx, d.dy, LOOK_SENSITIVITY);
}

/** Whether mouse steering may turn the player now (mouseSteer.ts steerAllowed with the live settings). */
function steerGate(forward: number, aim: number | null): boolean {
  return steerAllowed({
    enabled: controlSettingsStore.get().mouseSteer, forward, aim,
    pointerLocked: !!document.pointerLockElement, panelsOpen: escapeLayers.hasOpen(),
  });
}

const CLICK_RING_COLOR = "#f0b030";
const CLICK_RING_INNER_COLOR = "#ffd97a";
const MIN_PLANE_FALLBACK_RAY_Y = -0.02;

/**
 * Lightweight, unlit golden ground ring shown ONLY while a click-to-move destination is active.
 * Never mounted on the first untouched frame (`walkTarget === null`) and ignored by all raycasts.
 */
function ClickWalkRing({
  target,
  floorY,
  reducedMotion,
}: {
  target: ClickWalkTarget;
  floorY: number;
  reducedMotion: boolean;
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const pulse = useRef(0);
  const y = floorY + CLICK_WALK_RING_LIFT;

  useFrame((_, rawDelta) => {
    const mesh = ringRef.current;
    if (!mesh) return;
    if (reducedMotion) {
      mesh.scale.setScalar(1);
      return;
    }
    pulse.current += Math.min(rawDelta, 0.05) * 3.4;
    const s = 1 + Math.sin(pulse.current) * 0.08;
    mesh.scale.setScalar(s);
  });

  return (
    <group
      name={CLICK_WALK_RING_NAME}
      position={[target.x, y, target.z]}
      userData={{ clickWalkIgnore: true }}
    >
      <mesh
        ref={ringRef}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={2}
        raycast={() => null}
      >
        <ringGeometry args={[0.26, 0.35, 32]} />
        <meshBasicMaterial
          color={CLICK_RING_COLOR}
          transparent
          opacity={0.82}
          depthWrite={false}
          side={THREE.DoubleSide}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={2} raycast={() => null}>
        <circleGeometry args={[0.07, 16]} />
        <meshBasicMaterial
          color={CLICK_RING_INNER_COLOR}
          transparent
          opacity={0.7}
          depthWrite={false}
          side={THREE.DoubleSide}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </mesh>
    </group>
  );
}

/** Third-person player: WASD/arrows move, click ground to walk, the mouse steers while walking, drag with the mouse to look, Shift runs, Q/R turn, wheel/pinch zoom (docs/CONTROLS.md). */
export function PlayerController({
  markers,
  onNearby,
  onMove,
  teleportTo,
  bounds = 38,
  obstacles = [],
  onPosition,
  interior = false,
  placeKind = interior ? "house" : "plaza",
  groundAt = (x, z) => groundYAt(placeKind, x, z),
  spawn = { x: 3.2, z: 7.5 },
  preset = null,
  cameraBlockers = obstacles,
  waitForWorld = false,
  locked = false,
  seated = null,
}: PlayerControllerProps) {
  const group = useRef<THREE.Group>(null);
  const look = useRef<Look>({ yaw: spawn.yaw ?? 0, pitch: interior ? VIEW.interior.pitch : VIEW.exterior.pitch });
  const [nearbyId, setNearbyId] = useState<string | null>(null);
  const lastSent = useRef(0);
  const appliedTeleport = useRef(0);
  const lastPos = useRef(0);
  const snapped = useRef(false);
  const velocity = useRef<Velocity>(STILL);
  // The zoom level this place's canvas asked for, and the eased zoom the camera shows.
  const requestedZoom = useRef(DEFAULT_ZOOM);
  const shownZoom = useRef(DEFAULT_ZOOM);
  const onNearbyRef = useRef(onNearby);
  // Simulated time (ms) the walk has been advanced to: locomotion samples are stamped with it, so the
  // gait reads the speed the player really moved at, whatever the frame rate. Starts at mount, so the
  // first sample after INITIAL_PLAYER (tMs 0) re-syncs.
  const simMs = useRef(performance.now());
  // DEV hook only: simulated seconds of signed Q/R turning and of walking forward or back (not held).
  const turnS = useRef(0);
  const walkS = useRef(0);
  onNearbyRef.current = onNearby;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const seatedRef = useRef(seated);
  seatedRef.current = seated;
  const waitForWorldRef = useRef(waitForWorld);
  waitForWorldRef.current = waitForWorld;
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  const groundAtRef = useRef(groundAt);
  groundAtRef.current = groundAt;
  const spawnRef = useRef(spawn);
  spawnRef.current = spawn;

  // Click-to-move: active walk state (null on arrival so nothing renders or runs before the user clicks).
  const walkStateRef = useRef<ClickWalkState | null>(null);
  const [walkTarget, setWalkTarget] = useState<ClickWalkTarget | null>(null);
  const clearWalkTarget = useCallback(() => {
    if (walkStateRef.current === null) return;
    walkStateRef.current = null;
    setWalkTarget(null);
  }, []);

  // Cancel any active click-to-move walk on place/spawn changes or when locked/seated.
  useEffect(() => {
    clearWalkTarget();
  }, [placeKind, spawn.x, spawn.z, locked, seated, clearWalkTarget]);

  // Exposed for tests: the arrival view must be pedestrian height and level.
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__nervixView = { exterior: VIEW.exterior, interior: VIEW.interior };

  const { camera, gl, scene, size } = useThree();

  // Click-to-move: deliberate left-clicks on the canvas raycast into the scene, preserving door/interactive clicks.
  const pickTools = useRef<{
    raycaster: THREE.Raycaster;
    ndc: THREE.Vector2;
    plane: THREE.Plane;
    planeHit: THREE.Vector3;
  } | null>(null);
  useEffect(() => {
    return bindCanvasClick(gl.domElement, window, (clientX, clientY) => {
      if (
        lockedRef.current ||
        seatedRef.current ||
        holdsWalking(waitForWorldRef.current, arrivalDrawn.get(), lockedRef.current) ||
        document.pointerLockElement
      ) {
        return;
      }
      const g = group.current;
      if (!g) return;
      const rect = gl.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const tools =
        pickTools.current ??
        (pickTools.current = {
          raycaster: new THREE.Raycaster(),
          ndc: new THREE.Vector2(),
          plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
          planeHit: new THREE.Vector3(),
        });
      tools.ndc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      tools.raycaster.setFromCamera(tools.ndc, camera);
      const hits = tools.raycaster.intersectObjects(scene.children, true) as unknown as readonly RaycastHitLike[];
      const picked = classifyClickWalkHits(hits);
      if (picked.kind === "interactive") return;

      let dest: { x: number; z: number } | null = null;
      if (picked.kind === "point") {
        dest = { x: picked.x, z: picked.z };
      } else if (tools.raycaster.ray.direction.y < MIN_PLANE_FALLBACK_RAY_Y) {
        const groundY = Number.isFinite(g.position.y)
          ? g.position.y
          : groundAtRef.current(spawnRef.current.x, spawnRef.current.z);
        tools.plane.setComponents(0, 1, 0, -groundY);
        if (tools.raycaster.ray.intersectPlane(tools.plane, tools.planeHit)) {
          dest = { x: tools.planeHit.x, z: tools.planeHit.z };
        }
      }
      if (!dest) return;

      const next = startClickWalk({ x: g.position.x, z: g.position.z }, dest, boundsRef.current, {
        radius: PLAYER_RADIUS,
      });
      if (!next) {
        clearWalkTarget();
        return;
      }
      walkStateRef.current = next;
      setWalkTarget(next.target);
    });
  }, [gl, camera, scene, clearWalkTarget]);

  // CT6: wheel, pinch, double-click and Z zoom, owned by this place's canvas: a new place starts at level 1.
  useEffect(() => bindZoom(gl.domElement, window, (level) => { requestedZoom.current = level; }, ZOOM_INPUTS), [gl]);

  // A nearby prompt belongs to this place only: clear it when the place (canvas) goes away.
  useEffect(() => () => onNearbyRef.current(null), []);

  // Movement keys (one typing filter, cleared on blur, hidden tab and Meta) and drag-to-orbit.
  const clock = useRef<ReturnType<typeof driveClock> | null>(null);
  useEffect(() => {
    const keys = { current: EMPTY_KEYS };
    const read = () => withTouch(driveFrom(keys.current, touch), touchPad.get());
    const timeline = driveClock(read(), performance.now());
    clock.current = timeline;
    const changed = (cancelled: boolean) => timeline.change(performance.now(), read(), cancelled);
    const unbind = bindHeldKeys(window, document, keys, changed);
    const unsubscribe = touchPad.subscribe(changed);
    return () => { unbind(); unsubscribe(); clock.current = null; };
  }, []);
  // Mouse steering while walking (mouseSteer.ts): the pending turn from real cursor movement. Aims are
  // stamped and replayed in time order with the key edges (driveClock), like the keys themselves.
  const steer = useRef<SteerState>(NO_STEER);
  const steerRate = useRef(0);
  useEffect(() => bindMouseSteer(gl.domElement, window, document, (a, rebase) => {
    clock.current?.aim(performance.now(), a, rebase);
  }), [gl]);
  useDragLook(gl.domElement, (dx, dy) => {
    if (lockedRef.current) return;
    look.current = settledLook(look.current, dx, dy);
  });
  // CT5: optional pointer lock (a local preference), camera boom pull-in and reduced motion.
  const settings = useControlSettings();
  const reducedMotion = useReducedMotion();
  const boom = useRef(Number.NaN);
  // Smoothed camera pivot (cameraFollow.ts), the last presented frame time and player position.
  const pivot = useRef<Pivot | null>(null);
  const lastFrame = useRef<number | null>(null);

  useEffect(() => {
    if (!settings.pointerLock) return undefined;
    return bindPointerLockLook(gl.domElement, document, (dx, dy) => {
      if (lockedRef.current) return;
      look.current = settledLook(look.current, dx, dy);
    });
  }, [gl, settings.pointerLock]);

  useFrame((_, rawDelta) => {
    const g = group.current;
    if (!g) return;

    // Every per-frame rate (walk, camera follow, zoom, boom) runs on the presented frame time.
    const now = frameTime(document.timeline, () => performance.now());
    const delta = frameDelta(lastFrame.current === null ? rawDelta : (now - lastFrame.current) / 1000);
    lastFrame.current = now;
    if (teleportTo && teleportTo.key !== appliedTeleport.current) {
      appliedTeleport.current = teleportTo.key;
      // A doorway or fast-travel arrival starts a new movement and camera frame.
      clearWalkTarget();
      velocity.current = STILL;
      boom.current = Number.NaN;
      pivot.current = null;
      snapped.current = false;
      simMs.current += TELEPORT_RESYNC_MS;
      g.position.set(teleportTo.x, groundAt(teleportTo.x, teleportTo.z), teleportTo.z);
      if (teleportTo.yaw !== undefined) look.current = { ...look.current, yaw: teleportTo.yaw };
    }

    // CT6 smooth walking, timed between input changes (driveClock) and collision-checked in short steps.
    // Advanced to the presented frame's time, not to whenever this callback runs: each frame then
    // moves the player by exactly the interval it is on screen for (no judder at a steady 60 fps).
    const startX = g.position.x, startZ = g.position.z;
    // Until the world is drawn time passes but nobody walks (no empty-world walk, no banked motion).
    // Seated at a poker table the player stays put as well.
    const held = holdsWalking(waitForWorld, arrivalDrawn.get(), locked);
    // A text field holding the keyboard (the chat after T) stops a click-walk: typing never moves the avatar.
    const typing = isTypingTarget(document.activeElement);
    clock.current?.advance(now, (drive, dt) => {
      simMs.current += dt * 1000;
      if (held) {
        clearWalkTarget();
        velocity.current = STILL;
        steer.current = steerStep(steer.current, { allowed: false, halfFov: 0, sensitivity: 0, dt }).state;
        steerRate.current = 0;
        return;
      }
      turnS.current += drive.turn * dt;
      if (drive.forward !== 0) walkS.current += dt;
      if (drive.turn !== 0) look.current = { ...look.current, yaw: turnYaw(look.current.yaw, drive.turn, dt) };
      // Cursor movement steers while walking forward, adding to Q/R; it stops at once when not allowed.
      const allowed = steerGate(drive.forward, steer.current.prev);
      const halfFov = camera instanceof THREE.PerspectiveCamera ? halfHorizontalFov(camera.fov, camera.aspect) : 0;
      const stepped = steerStep(steer.current, { allowed, halfFov, sensitivity: controlSettingsStore.get().lookSensitivity, dt });
      steer.current = stepped.state;
      steerRate.current = dt > 0 ? stepped.turn / dt : 0;
      if (stepped.turn !== 0) look.current = { ...look.current, yaw: look.current.yaw + stepped.turn };

      const from = { x: g.position.x, z: g.position.z };
      let targetVel: Velocity;
      if (shouldCancelClickWalk({ drive, locked, seated, held, typing })) {
        clearWalkTarget();
        const dir = moveVector(drive.forward, drive.strafe, look.current.yaw);
        const speed = targetSpeed(drive);
        targetVel = { x: dir.x * speed, z: dir.z * speed };
      } else if (walkStateRef.current !== null) {
        const clickStep = stepClickWalk(walkStateRef.current, from, bounds, dt, groundSpeed(drive.run), {
          radius: PLAYER_RADIUS,
        });
        walkStateRef.current = clickStep.state;
        if (clickStep.state === null) setWalkTarget(null);
        targetVel = clickStep.velocity;
      } else {
        targetVel = STILL;
      }

      const step = travelStep(velocity.current, targetVel, dt);
      if (step.dx === 0 && step.dz === 0) {
        velocity.current = step.velocity;
        return;
      }
      const next = resolveMove(from, { x: from.x + step.dx, z: from.z + step.dz }, obstacles, PLAYER_RADIUS, bounds);
      // A wall stops the push into it: no banked speed lurches the player on when the wall ends.
      velocity.current = clipVelocity(step.velocity, step, { dx: next.x - from.x, dz: next.z - from.z });
      // No g.rotation.y here: the skinned avatar turns itself toward travel (LocalAvatar).
      g.position.x = next.x;
      g.position.z = next.z;
    }, () => { clearWalkTarget(); velocity.current = STILL; }, (edge, drive) => {
      // A cursor move counts with the drive at its own time: it steers only if made while walking.
      steer.current = aimSteerAt(steer.current, edge.aim, edge.rebase, (aim) => !held && steerGate(drive.forward, aim));
    });

    // Follow walkable stairs and landings smoothly (groundHeight.ts).
    const targetY = groundAt(g.position.x, g.position.z);
    g.position.y = snapped.current ? easeGroundY(g.position.y, targetY, delta, reducedMotion) : targetY;

    const wall = performance.now();
    if (onMove && wall - lastSent.current > 150 && (g.position.x !== startX || g.position.z !== startZ)) {
      lastSent.current = wall;
      onMove(g.position.x, g.position.z);
    }
    // Read-only player state for presence and the scene: the look yaw (forward = (-sin, -cos)).
    playerState.publish({ x: g.position.x, z: g.position.z, yaw: look.current.yaw, tMs: simMs.current });

    // CT6 zoom: level 1 is exactly the judged camera; further out the boom lifts and, outdoors, goes aerial.
    const zoomTarget = requestedZoom.current;
    shownZoom.current = snapped.current ? lerpZoom(shownZoom.current, zoomTarget, delta, undefined, reducedMotion) : zoomTarget;
    // An upright phone gets its own framing (portraitView.ts); a wide frame the judged rig itself.
    const base = viewForAspect(interior ? VIEW.interior : VIEW.exterior, size.width / size.height, interior);
    const rig = zoomedRig(base, look.current, cameraBlockers, shownZoom.current, interior, PITCH_LIMITS.max);
    // The pivot follows the player with no lag at any steady speed (cameraFollow.ts); the camera sits
    // exactly on its boom, over the right shoulder so the avatar never covers the centre of the view,
    // pulled in before a wall or, aerial, a roof.
    const moved = { x: delta > 0 ? (g.position.x - startX) / delta : 0, z: delta > 0 ? (g.position.z - startZ) / delta : 0 };
    pivot.current = followPivot(snapped.current ? pivot.current : null, { x: g.position.x, z: g.position.z }, moved, delta, reducedMotion);
    const frame = pulledInCamera({
      at: { x: pivot.current.x, z: pivot.current.z }, look: rig.look, view: rig.view,
      blockers: rig.blockers, boom: boom.current, delta, reducedMotion,
      velocity: { x: pivot.current.vx, z: pivot.current.vz }, groundY: g.position.y,
    });
    boom.current = frame.boom;
    camera.position.set(frame.camera.x, frame.camera.y, frame.camera.z);
    snapped.current = true;
    camera.lookAt(frame.target.x, frame.target.y, frame.target.z);

    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__nervixPlayer = {
        x: +g.position.x.toFixed(2), y: +g.position.y.toFixed(3), z: +g.position.z.toFixed(2), yaw: +look.current.yaw.toFixed(3),
        cx: +camera.position.x.toFixed(2), cy: +camera.position.y.toFixed(2), cz: +camera.position.z.toFixed(2),
        lookY: +camera.getWorldDirection(new THREE.Vector3()).y.toFixed(3),
        zoom: zoomTarget, shownZoom: +shownZoom.current.toFixed(3), steer: +steerRate.current.toFixed(3),
        // Test-visible simulated state: the frame time this pose reflects, whether walking is held,
        // and cumulative simulated seconds of signed Q/R turning and of walking (unheld steps only).
        t: now, held, locked, turnS: turnS.current, walkS: walkS.current,
      };
    }

    const nowPos = performance.now();
    // W6: the slow copy of the pose the shell's compass strip subscribes to (poseStore.ts keeps about ten a second).
    playerPose.write(g.position.x, g.position.z, look.current.yaw, nowPos);
    if (onPosition && nowPos - lastPos.current > 120) {
      lastPos.current = nowPos;
      onPosition(g.position.x, g.position.z);
    }

    const best = nearestMarker(markers, g.position.x, g.position.z, INTERACT_DISTANCE);
    if ((best?.id ?? null) !== nearbyId) {
      setNearbyId(best?.id ?? null);
      onNearby(best);
    }
  });

  return (
    <>
      <group ref={group} name="player" position={[spawn.x, groundAt(spawn.x, spawn.z), spawn.z]}>
        {/* Remounted on sitting down so the figure faces the table at once. */}
        <LocalAvatar preset={preset} key={seated ? "seated" : "standing"} spawnYaw={seated?.yaw ?? spawn.yaw ?? 0} seated={seated} />
      </group>
      {walkTarget && <ClickWalkRing target={walkTarget} floorY={groundAt(walkTarget.x, walkTarget.z)} reducedMotion={reducedMotion} />}
    </>
  );
}
