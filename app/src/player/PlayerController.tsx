import { useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Marker } from "../scene/CityScene";
import { touch, touchPad, withTouch } from "../net/input";
import { useDragLook } from "../input/useDragLook";
import { bindHeldKeys, EMPTY_KEYS } from "../input/keys";
import { bindPointerLockLook } from "../input/pointerLockLook";
import { driveClock, driveFrom, travelStep, frameDelta, turnYaw, groundSpeed } from "../input/movement";
import { scaleLook } from "../ui/controlSettingsModel";
import { controlSettingsStore, useControlSettings, useReducedMotion } from "../ui/useControlSettings";
import { LocalAvatar } from "./LocalAvatar";
import { applyLook, moveVector, pulledInCamera, resolveMove, PITCH_LIMITS, VIEW, type Box, type Look, type ViewRig } from "./cameraRig";
import { playerState } from "./playerState";
import { bindZoom, lerpZoom, DEFAULT_ZOOM } from "../input/zoom";

const INTERACT_DISTANCE = 2.6;
const PLAYER_RADIUS = 0.35;
const LOOK_SENSITIVITY = 0.005;

export interface PlayerControllerProps {
  markers: Marker[];
  onNearby: (m: Marker | null) => void;
  onMove?: (x: number, z: number) => void;
  teleportTo?: { x: number; z: number; key: number; yaw?: number } | null;
  bounds?: number | Box;
  obstacles?: Box[];
  onPosition?: (x: number, z: number) => void;
  interior?: boolean;
  spawn?: { x: number; z: number; yaw?: number };
  /** The player's avatar preset (null: default). */
  preset?: string | null;
  /** Boxes the camera boom must not pass through (collision boxes, room walls); the scene supplies them. */
  cameraBlockers?: readonly Box[];
}

/** Look delta (px) after the player's sensitivity and invert-Y settings. */
function settledLook(look: Look, dx: number, dy: number): Look {
  const d = scaleLook(controlSettingsStore.get(), dx, dy);
  return applyLook(look, d.dx, d.dy, LOOK_SENSITIVITY);
}

/** Third-person player: WASD/arrows move, drag with the mouse to look, Shift runs, Q/R turn (docs/CONTROLS.md). */
export function PlayerController({
  markers,
  onNearby,
  onMove,
  teleportTo,
  bounds = 38,
  obstacles = [],
  onPosition,
  interior = false,
  spawn = { x: 3.2, z: 7.5 },
  preset = null,
  cameraBlockers = obstacles,
}: PlayerControllerProps) {
  const group = useRef<THREE.Group>(null);
  const look = useRef<Look>({ yaw: spawn.yaw ?? 0, pitch: interior ? VIEW.interior.pitch : VIEW.exterior.pitch });
  const [nearbyId, setNearbyId] = useState<string | null>(null);
  const lastSent = useRef(0);
  const appliedTeleport = useRef(0);
  const lastPos = useRef(0);
  const snapped = useRef(false);
  const velocity = useRef({ x: 0, z: 0 });
  const requestedZoom = useRef(DEFAULT_ZOOM);
  const smoothZoom = useRef(DEFAULT_ZOOM);
  const onNearbyRef = useRef(onNearby);
  onNearbyRef.current = onNearby;

  // Exposed for tests: the arrival view must be pedestrian height and level.
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__nervixView = { exterior: VIEW.exterior, interior: VIEW.interior };

  const { camera, gl } = useThree();

  useEffect(() => bindZoom(gl.domElement, window, (level) => { requestedZoom.current = level; }), [gl]);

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
  useDragLook(gl.domElement, (dx, dy) => {
    look.current = settledLook(look.current, dx, dy);
  });

  // CT5: optional pointer lock (a local preference), camera boom pull-in and reduced motion.
  const settings = useControlSettings();
  const reducedMotion = useReducedMotion();
  const boom = useRef(Number.NaN);

  useEffect(() => {
    if (!settings.pointerLock) return undefined;
    return bindPointerLockLook(gl.domElement, document, (dx, dy) => {
      look.current = settledLook(look.current, dx, dy);
    });
  }, [gl, settings.pointerLock]);

  useFrame((_, rawDelta) => {
    const g = group.current;
    if (!g) return;

    const delta = frameDelta(rawDelta);
    if (teleportTo && teleportTo.key !== appliedTeleport.current) {
      appliedTeleport.current = teleportTo.key;
      // A doorway or fast-travel arrival starts a new movement and camera frame.
      velocity.current = { x: 0, z: 0 };
      boom.current = Number.NaN;
      snapped.current = false;
      g.position.set(teleportTo.x, 0, teleportTo.z);
      if (teleportTo.yaw !== undefined) look.current = { ...look.current, yaw: teleportTo.yaw };
    }

    // --- Smooth acceleration-based movement ---
    const startX = g.position.x, startZ = g.position.z;
    clock.current?.advance(performance.now(), (drive, dt) => {
      if (drive.turn !== 0) look.current = { ...look.current, yaw: turnYaw(look.current.yaw, drive.turn, dt) };

      const dir = moveVector(drive.forward, drive.strafe, look.current.yaw);
      const desiredSpeed = groundSpeed(drive.run);
      const targetVel = { x: dir.x * desiredSpeed, z: dir.z * desiredSpeed };
      const { velocity: newVel, dx, dz } = travelStep(velocity.current, targetVel, dt);
      velocity.current = newVel;

      // Only move if there's actual velocity (avoids micro-jitter)
      const speed = Math.hypot(newVel.x, newVel.z);
      if (speed > 0.001) {
        const from = { x: g.position.x, z: g.position.z };
        const next = resolveMove(
          from,
          { x: from.x + dx, z: from.z + dz },
          obstacles, PLAYER_RADIUS, bounds
        );
        g.position.x = next.x;
        g.position.z = next.z;
      }
    }, () => { velocity.current = { x: 0, z: 0 }; });

    const now = performance.now();
    if (onMove && now - lastSent.current > 150 && (g.position.x !== startX || g.position.z !== startZ)) {
      lastSent.current = now;
      onMove(g.position.x, g.position.z);
    }

    // Read-only player state for presence and the scene: the look yaw (forward = (-sin, -cos)).
    playerState.publish({ x: g.position.x, z: g.position.z, yaw: look.current.yaw, tMs: performance.now() });

    // --- Camera with zoom + aerial mode ---
    const zoomLevel = requestedZoom.current;
    smoothZoom.current = reducedMotion ? zoomLevel : lerpZoom(smoothZoom.current, zoomLevel, delta);

    const baseView: ViewRig = interior ? VIEW.interior : VIEW.exterior;
    const zoomLift = Math.max(0, smoothZoom.current - 1) * 0.25;
    const effectiveView: ViewRig = {
      ...baseView,
      distance: baseView.distance * smoothZoom.current,
    };

    // Zoom alone does not prove the camera cleared a wall or a rooftop.

    const frame = pulledInCamera({
      at: { x: g.position.x, z: g.position.z },
      look: { ...look.current, pitch: Math.min(PITCH_LIMITS.max, look.current.pitch + zoomLift) },
      view: effectiveView,
      blockers: cameraBlockers,
      boom: boom.current,
      delta,
      reducedMotion,
    });
    boom.current = frame.boom;

    const target = new THREE.Vector3(frame.camera.x, frame.camera.y, frame.camera.z);
    if (!snapped.current) {
      camera.position.copy(target);
      snapped.current = true;
    } else {
      camera.position.lerp(target, frame.alpha);
    }
    camera.lookAt(frame.target.x, frame.target.y, frame.target.z);

    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__nervixPlayer = {
        x: +g.position.x.toFixed(2), z: +g.position.z.toFixed(2), yaw: +look.current.yaw.toFixed(3),
        cx: +camera.position.x.toFixed(2), cy: +camera.position.y.toFixed(2), cz: +camera.position.z.toFixed(2),
        lookY: +camera.getWorldDirection(new THREE.Vector3()).y.toFixed(3),
        zoom: +smoothZoom.current.toFixed(2),
      };
    }

    const nowPos = performance.now();
    if (onPosition && nowPos - lastPos.current > 120) {
      lastPos.current = nowPos;
      onPosition(g.position.x, g.position.z);
    }

    let best: Marker | null = null;
    let bestDist = INTERACT_DISTANCE;
    for (const m of markers) {
      const d = Math.hypot(m.position[0] - g.position.x, m.position[2] - g.position.z);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    if ((best?.id ?? null) !== nearbyId) {
      setNearbyId(best?.id ?? null);
      onNearby(best);
    }
  });

  return (
    <group ref={group} name="player" position={[spawn.x, 0, spawn.z]}>
      <LocalAvatar preset={preset} spawnYaw={spawn.yaw ?? 0} />
    </group>
  );
}
