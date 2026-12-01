/**
 * Remote crowd (C6): other players in the current place, interpolated between presence ticks and
 * drawn at three levels of detail (world/remoteCrowd.ts). Replaces scene/RemotePlayers.tsx.
 *
 * With the K1 kit (the normal case):
 * - near (the shadow tier: within 8 m, at most 8): one SkinnedAvatar per player, in the player's
 *   own preset, animated by the locomotion blend from its interpolated position, like the local
 *   player, the pedestrians and the NPCs (feet planted, no glide); a player on an AV2 hero body
 *   is drawn as that hero within the hero kit's LOD distance and as its K1 stand-in beyond it;
 * - mid (the rest of the 30 nearest within 25 m): the K1 figure baked per preset shape at idle and
 *   at frames of the walk and run cycles, one BatchedMesh per material slot (crowdBatch.ts); each
 *   player steps through the gait frames by its own speed and phase, coloured from its preset
 *   (a hero body's stand-in preset once the hero kit has loaded, withStandIns);
 * - far: one instanced impostor, coloured the same way.
 * Until the kit is baked, or if it fails, near and mid draw the instanced pawn instead.
 *
 * Draw calls do not grow with the room: at most 8 skinned figures (8 calls each, one per material,
 * dressK1 merges them), 8 batched slot meshes, 1 impostor mesh, at most CROWD_LIMITS.labelCap label
 * sprites, and on the baked arrival square one contact-shadow decal per full-detail figure
 * (RemoteCrowdShadows.tsx). React re-renders only when the presence list or the near set changes.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { RemotePlayer } from "../net/presenceCore";
import { AVATAR_PRESETS } from "../net/api/avatar";
import { Avatar } from "../player/Avatar";
import { advanceCrowdPhases, type LocomotionSample } from "../world/locomotion";
import {
  CROWD_LIMITS, DEFAULT_BODY, crowdStats, emptyCrowd, ingestPlayers, planCrowd, withStandIns, type Crowd, type CrowdPlan,
} from "../world/remoteCrowd";
import {
  CROWD_CAPACITY, createImpostor, createPawnFigure, createPresetColours, fullTiers, noRaycast, prepareInstanced, writeCrowd,
  type CrowdPart,
} from "./RemoteCrowdParts";
import { K1CrowdFigureLoader, disposeK1Figure, type K1CrowdFigure } from "./RemoteCrowdK1";
import { createSlotBatches, disposeSlotBatches, writeSlotBatches } from "./crowdBatch";
import { CrowdLabels } from "./RemoteCrowdLabels";
import { CrowdContactShadows, placeContactShadows, type ShadowSlots } from "./RemoteCrowdShadows";
import { SkinnedAvatar } from "./SkinnedAvatar";
import { useHeroKit } from "./heroDress";
import { createDrawCounter, frameDrawCalls, type DrawCounts } from "../world/drawCounter";

/** Longest frame step (s) the gait phases integrate: a stalled tab resumes mid-stride. */
const MAX_GAIT_STEP_S = 0.1;

/** DEV hook refresh interval for E2E (ms). */
const DEBUG_EVERY_MS = 500;

type FrameDraws = Readonly<{ crowd: DrawCounts; calls: number; triangles: number }>;

/**
 * DEV-only test hook (E2E crowd.spec.ts, avatar-look.spec.ts): tier counts, the skinned near
 * figures mounted, each planned player's body and tier, and the last whole frame's draws.
 * `crowdCalls`/`crowdShadowCalls` are the crowd's own draws over every pass of the frame;
 * `frameCalls`/`frameTriangles` are the whole frame (all passes, the shadow maps included).
 */
function publishDebug(plan: CrowdPlan, draws: FrameDraws, skinned: number): void {
  const stats = crowdStats(plan);
  (window as unknown as Record<string, unknown>).__nervixCrowd = Object.freeze({
    ...stats,
    skinned,
    bodies: plan.map((e) => Object.freeze({ id: e.id, body: e.body, tier: e.tier })),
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

interface NearPlayer {
  readonly id: string;
  readonly preset: string;
  readonly body: string;
  /** Body rotation.y when the figure mounts; afterwards it turns toward travel (SkinnedAvatar). */
  readonly heading: number;
}

interface SampleRef {
  current: LocomotionSample;
}

const paletteOf = (preset: string) => (AVATAR_PRESETS.find((p) => p.id === preset) ?? AVATAR_PRESETS[0]).palette;

/** One near remote player as a skinned K1 figure; RemoteCrowd moves its group every frame. */
function NearSkinned({ player, source, groups }: { player: NearPlayer; source: SampleRef; groups: Map<string, THREE.Group> }) {
  const bind = useCallback(
    (g: THREE.Group | null) => {
      if (!g) {
        groups.delete(player.id);
        return;
      }
      g.position.set(source.current.x, 0, source.current.z);
      groups.set(player.id, g);
    },
    [groups, player.id, source],
  );
  return (
    <group ref={bind} name={`crowd_near_${player.id}`}>
      <SkinnedAvatar
        preset={player.preset}
        body={player.body}
        heroLod
        rim
        source={source}
        initialHeading={player.heading}
        fallback={<Avatar palette={paletteOf(player.preset)} shadow={false} />}
      />
    </group>
  );
}

const nearKeyOf = (plan: CrowdPlan) => plan.map((e) => `${e.id}:${e.preset}:${e.body}`).join("|");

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

const NO_STAND_INS: ReadonlyMap<string, string> = new Map();
const hasHeroBody = (p: RemotePlayer) => {
  const body = typeof p.body === "string" && p.body.length > 0 ? p.body : DEFAULT_BODY;
  return body !== "k1";
};

/**
 * Hero id to K1 stand-in preset, for the tiers that never draw a hero. The hero kit is fetched only
 * once someone in the room is on a hero body, and stays loaded after that (no refetch churn).
 */
function useStandIns(players: readonly RemotePlayer[]): ReadonlyMap<string, string> {
  const [wanted, setWanted] = useState(false);
  const anyHero = players.some(hasHeroBody);
  useEffect(() => {
    if (anyHero) setWanted(true);
  }, [anyHero]);
  const { kit } = useHeroKit(wanted || anyHero);
  return useMemo(() => (kit ? new Map(kit.heroes.map((h) => [h.id, h.k1Preset])) : NO_STAND_INS), [kit]);
}

/** Other players. Presence already excludes this player and anyone outside the current place. */
export function RemoteCrowd({ players }: { players: readonly RemotePlayer[] }) {
  const root = useRef<THREE.Group | null>(null);
  const frameDraws = useFrameDraws(root);
  const pawn = useMemo(createPawnFigure, []);
  const [k1, setK1] = useState<K1CrowdFigure | null>(null);
  const onK1 = useCallback((next: K1CrowdFigure) => setK1(next), []);
  const batches = useMemo(() => (k1 ? createSlotBatches(k1) : []), [k1]);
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
  const phases = useRef<ReadonlyMap<string, number>>(new Map());
  const [nearPlayers, setNearPlayers] = useState<readonly NearPlayer[]>([]);
  const nearKey = useRef("");
  const nearGroups = useRef(new Map<string, THREE.Group>());
  const nearSamples = useRef(new Map<string, SampleRef>());
  const standIns = useStandIns(players);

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
      for (const part of pawn.parts) {
        part.geometry.dispose();
        part.material.dispose();
      }
    },
    [pawn],
  );
  useEffect(() => () => {
    if (k1) disposeK1Figure(k1);
  }, [k1]);
  useEffect(() => () => disposeSlotBatches(batches), [batches]);
  useEffect(
    () => () => {
      impostor.geometry.dispose();
      impostor.material.dispose();
    },
    [impostor],
  );

  /** Moves the skinned near figures and their locomotion samples; re-renders when the near set changes. */
  function placeNear(entries: CrowdPlan, now: number): void {
    for (const e of entries) {
      const sample = Object.freeze({ x: e.x, z: e.z, tMs: now });
      const held = nearSamples.current.get(e.id);
      if (held) held.current = sample;
      else nearSamples.current.set(e.id, { current: sample });
      nearGroups.current.get(e.id)?.position.set(e.x, 0, e.z);
    }
    const key = nearKeyOf(entries);
    if (key === nearKey.current) return;
    nearKey.current = key;
    const ids = new Set(entries.map((e) => e.id));
    for (const id of [...nearSamples.current.keys()]) if (!ids.has(id)) nearSamples.current.delete(id);
    setNearPlayers(Object.freeze(entries.map((e) => Object.freeze({ id: e.id, preset: e.preset, body: e.body, heading: e.bodyYaw }))));
  }

  useFrame(({ camera }, delta) => {
    const draws = frameDraws();
    const now = performance.now();
    const next = planCrowd(crowd.current, now, { x: camera.position.x, z: camera.position.z }, plan.current);
    plan.current = next;
    const drawn = withStandIns(next, standIns);
    writeCrowd(drawn, k1 ? null : pawn, { near: near.current, mid: mid.current, impostor: far.current }, colours);
    const tiers = fullTiers(drawn);
    if (k1) {
      phases.current = advanceCrowdPhases(phases.current, tiers.mid, Math.min(delta, MAX_GAIT_STEP_S), k1.durations);
      writeSlotBatches(batches, k1, tiers.mid, phases.current, colours);
    }
    placeNear(k1 ? tiers.near : [], now);
    placeContactShadows(shadowSlots.current, next);
    labels.current?.update(next);
    if (draws && now - lastDebug.current >= DEBUG_EVERY_MS) {
      lastDebug.current = now;
      publishDebug(next, draws, nearGroups.current.size);
    }
  });

  const readout = {
    kind: k1 ? "k1" : "pawn",
    heightM: +(k1 ?? pawn).heightM.toFixed(3),
    shapes: k1?.shapes.map((s) => ({ key: s.key, parts: s.parts, presets: s.presets })) ?? [],
  };
  return (
    <group ref={root} name="remote_crowd" userData={{ figure: readout }}>
      <K1CrowdFigureLoader onReady={onK1} />
      {!k1 && <PartSet key="near_pawn" parts={pawn.parts} shadow meshes={near.current} />}
      {!k1 && <PartSet key="mid_pawn" parts={pawn.parts} shadow={false} meshes={mid.current} />}
      {batches.map((b) => (
        <primitive key={b.mesh.uuid} object={b.mesh} />
      ))}
      {nearPlayers.map((p) => {
        const source = nearSamples.current.get(p.id);
        return source ? <NearSkinned key={p.id} player={p} source={source} groups={nearGroups.current} /> : null;
      })}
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
