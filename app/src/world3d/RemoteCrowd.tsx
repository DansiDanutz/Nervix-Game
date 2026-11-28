/**
 * Remote crowd (C6): other players in the current place, interpolated between presence ticks and
 * drawn at three levels of detail (world/remoteCrowd.ts). Replaces scene/RemotePlayers.tsx.
 *
 * Draw calls do not grow with the room: 6 part meshes for near full detail (shadow casters),
 * 6 for mid full detail, 1 impostor mesh, plus at most CROWD_LIMITS.labelCap label sprites, and on
 * the baked arrival square one contact-shadow decal per full-detail figure (RemoteCrowdShadows.tsx).
 * Positions update in the render loop; React re-renders only when the presence list changes.
 */
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { RemotePlayer } from "../net/presenceCore";
import { CROWD_LIMITS, crowdStats, emptyCrowd, ingestPlayers, planCrowd, type Crowd, type CrowdPlan } from "../world/remoteCrowd";
import {
  CROWD_CAPACITY, createCrowdParts, createImpostor, createPresetColours, noRaycast, prepareInstanced, writeCrowd,
  type CrowdPart,
} from "./RemoteCrowdParts";
import { CrowdLabels } from "./RemoteCrowdLabels";
import { CrowdContactShadows, placeContactShadows, type ShadowSlots } from "./RemoteCrowdShadows";
import { createDrawCounter, frameDrawCalls, type DrawCounts } from "../world/drawCounter";

/** DEV hook refresh interval for E2E (ms). */
const DEBUG_EVERY_MS = 500;

type FrameDraws = Readonly<{ crowd: DrawCounts; calls: number; triangles: number }>;

/**
 * DEV-only test hook (E2E crowd.spec.ts): tier counts and the last whole frame's draws.
 * `crowdCalls`/`crowdShadowCalls` are the crowd's own draws over every pass of the frame;
 * `frameCalls`/`frameTriangles` are the whole frame (all passes, the shadow maps included).
 */
function publishDebug(plan: CrowdPlan, draws: FrameDraws): void {
  const stats = crowdStats(plan);
  (window as unknown as Record<string, unknown>).__nervixCrowd = Object.freeze({
    ...stats,
    crowdCalls: draws.crowd.main,
    crowdShadowCalls: draws.crowd.shadow,
    frameCalls: draws.calls,
    frameTriangles: draws.triangles,
  });
}

const isDrawable = (o: THREE.Object3D): boolean =>
  (o as THREE.Mesh).isMesh === true || (o as THREE.Sprite).isSprite === true;

/**
 * DEV only: counts the frame that has just been drawn. Runs in useFrame, before this frame renders,
 * so it reads the previous frame. renderer.info is accumulated over the whole frame (autoReset off)
 * instead of being cleared by every pass of the post chain.
 */
function useFrameDraws(root: RefObject<THREE.Group | null>): () => FrameDraws | null {
  const gl = useThree((s) => s.gl);
  const counter = useMemo(createDrawCounter, []);
  useEffect(() => {
    if (!import.meta.env?.DEV) return undefined;
    const previous = gl.info.autoReset;
    gl.info.autoReset = false;
    gl.info.reset();
    return () => {
      gl.info.autoReset = previous;
    };
  }, [gl]);
  return () => {
    if (!import.meta.env?.DEV) return null;
    root.current?.traverse((o) => {
      if (isDrawable(o)) counter.attach(o);
    });
    const draws = Object.freeze({ crowd: counter.take(), calls: frameDrawCalls(gl.info.render), triangles: gl.info.render.triangles });
    gl.info.reset();
    return draws;
  };
}

function PartSet({ parts, shadow, meshes }: { parts: readonly CrowdPart[]; shadow: boolean; meshes: (THREE.InstancedMesh | null)[] }) {
  return (
    <>
      {parts.map((part, i) => {
        const capacity = CROWD_LIMITS.fullCap * part.locals.length;
        return (
          <instancedMesh
            key={part.key}
            name={`crowd_${shadow ? "near" : "mid"}_${part.key}`}
            args={[part.geometry, part.material, capacity]}
            castShadow={shadow}
            frustumCulled={false}
            raycast={noRaycast}
            ref={(mesh: THREE.InstancedMesh | null) => {
              prepareInstanced(mesh, capacity);
              meshes[i] = mesh;
            }}
          />
        );
      })}
    </>
  );
}

/** Other players. Presence already excludes this player and anyone outside the current place. */
export function RemoteCrowd({ players }: { players: readonly RemotePlayer[] }) {
  const root = useRef<THREE.Group | null>(null);
  const frameDraws = useFrameDraws(root);
  const parts = useMemo(createCrowdParts, []);
  const impostor = useMemo(createImpostor, []);
  const colours = useMemo(createPresetColours, []);
  const crowd = useRef<Crowd>(emptyCrowd());
  const plan = useRef<CrowdPlan>([]);
  const near = useRef<(THREE.InstancedMesh | null)[]>([]);
  const mid = useRef<(THREE.InstancedMesh | null)[]>([]);
  const far = useRef<THREE.InstancedMesh | null>(null);
  const labelGroup = useRef<THREE.Group | null>(null);
  const shadowSlots = useRef<ShadowSlots>([]);
  const labels = useRef<CrowdLabels | null>(null);
  const lastDebug = useRef(0);

  useEffect(() => {
    crowd.current = ingestPlayers(crowd.current, players, performance.now());
  }, [players]);

  useEffect(() => {
    const group = labelGroup.current;
    if (!group) return undefined;
    const pool = new CrowdLabels(group);
    labels.current = pool;
    return () => {
      pool.dispose();
      labels.current = null;
    };
  }, []);

  useEffect(
    () => () => {
      for (const part of parts) {
        part.geometry.dispose();
        part.material.dispose();
      }
      impostor.geometry.dispose();
      impostor.material.dispose();
    },
    [parts, impostor],
  );

  useFrame(({ camera }) => {
    const draws = frameDraws();
    const now = performance.now();
    const next = planCrowd(crowd.current, now, { x: camera.position.x, z: camera.position.z }, plan.current);
    plan.current = next;
    writeCrowd(next, parts, { near: near.current, mid: mid.current, impostor: far.current }, colours);
    placeContactShadows(shadowSlots.current, next);
    labels.current?.update(next);
    if (draws && now - lastDebug.current >= DEBUG_EVERY_MS) {
      lastDebug.current = now;
      publishDebug(next, draws);
    }
  });

  return (
    <group ref={root} name="remote_crowd">
      <PartSet parts={parts} shadow meshes={near.current} />
      <PartSet parts={parts} shadow={false} meshes={mid.current} />
      <instancedMesh
        name="crowd_impostor"
        args={[impostor.geometry, impostor.material, CROWD_CAPACITY]}
        frustumCulled={false}
        raycast={noRaycast}
        ref={(mesh: THREE.InstancedMesh | null) => {
          prepareInstanced(mesh, CROWD_CAPACITY);
          far.current = mesh;
        }}
      />
      <group ref={labelGroup} name="crowd_labels" />
      <CrowdContactShadows slots={shadowSlots.current} />
    </group>
  );
}
