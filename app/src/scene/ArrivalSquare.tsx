import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { usePrefetchedGLTF } from "../loading/usePrefetchedGLTF";
import { districtAssetUrl, type PlazaLayout, type PlazaLighting } from "./slice";
import { useLitClone } from "./metalReflection";
import { arrivalRig } from "./arrivalLighting";
import {
  DEFAULT_NIGHT_LIGHTMAP_INTENSITY,
  NIGHT_BACKGROUND,
  NIGHT_LIGHTMAP_FILE,
  districtMoodStore,
  festivalNightRig,
  isMoodToggleKey,
  type DistrictMood,
} from "./districtMood";
import { atmosphereStyle, buildPlazaParticles } from "./plazaAtmosphere";
import { isWindSwayNode, windPhaseFromName, windSwayAngle } from "./plazaWind";
import { glowStrength } from "./daylightGlow";
import { skyMaterial } from "./skyShader";
import { sunDirection } from "./fountainWater";
import { useArrivalMaterials } from "./arrivalMaterials";
import { ARRIVAL_MATERIAL_GRADE } from "./materialGrade";
import { gpuTierOf } from "../render/gpuTier";
import { isNodeRenderer, nodeKit } from "../render/nodeKit";
import { useQuality } from "../render/qualityStore";
import { cameraReach, skyDomeRadius, type Footprint } from "./skyDome";
import { arrivalDrawn } from "./arrivalReady";
import { arrivalCompile } from "./arrivalCompile";
import { useArrivalPrecompile } from "./useArrivalPrecompile";
import { useLandmarkFootprints } from "./useLandmarkFootprints";
import { arrivalFailedMessage } from "./arrivalMissing";
import { anisotropyLevel, anisotropyStats, rendererMaxAnisotropy, type AnisotropyRenderer, type AnisotropyStats, type TextureHost } from "../render/textureAnisotropy";

export const ARRIVAL_ROOT = "arrival_square";
export const arrivalUrl = (base: string, plaza: PlazaLayout) => districtAssetUrl(base, plaza.glb);

const SHADOW_EXTENT = 36; // metres either side of the sun target: covers the square and the street

/**
 * Blender's ArrivalWorld (six-stop ramp and cream cloud banks, skyRamp.ts) drawn as a tone-mapped
 * shader dome (skyShader.ts): Blender's camera sees its sky through the same view transform as the
 * buildings, while a scene background skips it.
 */
function SkyDome({ fogFar, far, reach }: { fogFar: number; far: number; reach: number }) {
  const time = useMemo(() => ({ value: 0 }), []);
  const gl = useThree((s) => s.gl);
  // Inside the camera far plane, which the quality tier may pull in, from anywhere the camera can be
  // (skyDome.ts). `far` comes from SceneView (the value CameraFar applies): camera.far is mutated in
  // place, which never re-renders a store reader.
  const r = skyDomeRadius(fogFar, far, reach);
  const geometry = useMemo(() => new THREE.SphereGeometry(r, 48, 24), [r]);
  const material = useMemo(() => (isNodeRenderer(gl) ? nodeKit().skyNodeMaterial(time) : skyMaterial(time)), [gl, time]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame((_, delta) => {
    time.value += delta;
  });
  return <mesh renderOrder={-1} frustumCulled={false} geometry={geometry} material={material} />;
}

/**
 * Warm golden-hour lighting from the manifest, graded against the Blender render and A01: an
 * amber sun, a peach-leaning sky over a terracotta ground, and an amber bounce opposite the sun
 * (see arrivalLighting.ts).
 * Rendered as a direct child of the Canvas so background/fog attach to the scene,
 * and outside Suspense so the first frame is already lit.
 */
export function ArrivalLighting({ lighting, far, bounds }: { lighting: PlazaLighting; far: number; bounds: Footprint }) {
  const [mood, setMood] = useState<DistrictMood>(() => districtMoodStore.get());
  useEffect(() => districtMoodStore.subscribe(setMood), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isMoodToggleKey(e as unknown as Parameters<typeof isMoodToggleKey>[0])) districtMoodStore.toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const background = mood === "night" ? NIGHT_BACKGROUND : lighting.background;
  const dayRig = arrivalRig(lighting);
  const rig = mood === "night" ? festivalNightRig(dayRig) : dayRig;
  const { sun, fog } = rig;
  // The quality tier sets the shadow map size; a new size needs a new map (three reallocates it).
  const shadowMap = useQuality().settings.shadowMapSize;
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const allocated = useRef(shadowMap);
  useEffect(() => {
    const shadow = sunRef.current?.shadow;
    if (!shadow || allocated.current === shadowMap) return;
    allocated.current = shadowMap;
    shadow.map?.dispose();
    shadow.map = null;
  }, [shadowMap]);
  return (
    <>
      <color attach="background" args={[background]} />
      <fog attach="fog" args={[fog.color, fog.near, fog.far]} />
      {/* Sized from the exported fog range, like the camera far plane (SceneView), not the graded fog. */}
      {mood === "golden" && <SkyDome fogFar={lighting.fog.far} far={far} reach={cameraReach(bounds)} />}
      <hemisphereLight args={[rig.hemisphere.sky, rig.hemisphere.ground, rig.hemisphere.intensity]} />
      <directionalLight position={rig.fill.position} color={rig.fill.color} intensity={rig.fill.intensity} />
      <directionalLight
        ref={sunRef}
        position={sun.position}
        color={sun.color}
        intensity={sun.intensity}
        castShadow
        shadow-mapSize-width={shadowMap}
        shadow-mapSize-height={shadowMap}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-SHADOW_EXTENT}
        shadow-camera-right={SHADOW_EXTENT}
        shadow-camera-top={SHADOW_EXTENT}
        shadow-camera-bottom={-SHADOW_EXTENT}
        shadow-camera-near={0.5}
        shadow-camera-far={Math.hypot(...sun.position) + SHADOW_EXTENT * 2}
      />
    </>
  );
}

function PlazaAtmosphere({ mood }: { mood: DistrictMood }) {
  const field = useMemo(() => buildPlazaParticles(72), []);
  const style = atmosphereStyle(mood);
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(field.basePositions), 3));
    return g;
  }, [field]);
  const material = useMemo(
    () =>
      new THREE.PointsMaterial({
        color: style.color,
        size: style.size,
        transparent: true,
        opacity: style.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    [style.color, style.opacity, style.size],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime * style.driftSpeed;
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const base = field.basePositions;
    const phases = field.phases;
    for (let i = 0; i < field.count; i++) {
      const p = phases[i];
      const idx = i * 3;
      arr[idx] = base[idx] + Math.sin(t + p) * 0.35;
      arr[idx + 1] = base[idx + 1] + Math.sin(t * 0.8 + p * 1.3) * 0.28;
      arr[idx + 2] = base[idx + 2] + Math.cos(t * 0.9 + p * 0.7) * 0.35;
    }
    pos.needsUpdate = true;
    material.opacity = style.opacity * (1 - style.pulseDepth * (0.5 + 0.5 * Math.sin(t * 2.2)));
  });
  // Dust is not a thing to hit: three gives every point a 1 m wide ray target, so it would block sight lines.
  return <points name="plaza_atmosphere" frustumCulled={false} geometry={geometry} material={material} raycast={() => null} />;
}

/** Caps the lamps' and windows' glow by day (daylightGlow.ts), before the first draw; the export's strength is kept for the night. */
function useGlow(root: THREE.Object3D, mood: DistrictMood) {
  useLayoutEffect(() => {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const std = m as THREE.MeshStandardMaterial;
        if (!std.isMeshStandardMaterial) continue;
        const exported = (std.userData.exportedGlow as number | undefined) ?? std.emissiveIntensity;
        std.userData.exportedGlow = exported;
        std.emissiveIntensity = glowStrength(std.name, exported, mood);
      }
    });
  }, [root, mood]);
}

/** The Blender arrival square (A01), drawn exactly where Blender placed it (district frame). */
export function ArrivalSquare({ plaza, base }: { plaza: PlazaLayout; base: string }) {
  const { scene } = usePrefetchedGLTF(arrivalUrl(base, plaza));
  const gl = useThree((s) => s.gl);
  // Surface detail over the bake is a per-pixel cost: GPU tier only (renderTier.ts).
  const detail = useMemo(() => gpuTierOf(gl) === "gpu", [gl]);
  const { hemisphere, sky, sun } = arrivalRig(plaza.lighting);
  const toSun = sunDirection(sun.position);
  const [tx, ty, tz] = toSun;
  const reflectionSun = useMemo(() => ({ direction: [tx, ty, tz] as const, color: sun.color }), [tx, ty, tz, sun.color]);
  const root = useLitClone(scene, hemisphere.sky, hemisphere.ground, ARRIVAL_MATERIAL_GRADE, reflectionSun);
  // Baked-lighting contract, surface detail over the bake and the animated fountain water (arrivalMaterials.ts).
  useArrivalMaterials(root, {
    center: [plaza.fountain.x, plaza.fountain.z],
    sky: sky.mid ?? sky.horizon,
    sunDirection: toSun,
    sunColor: sun.color,
    detail,
  });
  // Dual-lightmap Festival Night swap (N key or ?mood=night): loads ar_lightmap_night.jpg on demand.
  const [mood, setMood] = useState<DistrictMood>(() => districtMoodStore.get());
  useEffect(() => districtMoodStore.subscribe(setMood), []);
  useGlow(root, mood);
  const nightTexRef = useRef<THREE.Texture | null>(null);
  useEffect(() => {
    let cancelled = false;
    const applyLightmap = (tex: THREE.Texture | null, isNight: boolean) => {
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m || !("lightMap" in m)) continue;
          const lmMat = m as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
          if (!lmMat.lightMap && !lmMat.userData._dayLightMap) continue;
          if (!lmMat.userData._dayLightMap && lmMat.lightMap) {
            lmMat.userData._dayLightMap = lmMat.lightMap;
            lmMat.userData._dayLightMapIntensity = lmMat.lightMapIntensity;
          }
          if (isNight && tex) {
            lmMat.lightMap = tex;
            lmMat.lightMapIntensity = DEFAULT_NIGHT_LIGHTMAP_INTENSITY;
            lmMat.needsUpdate = true;
          } else if (!isNight && lmMat.userData._dayLightMap) {
            lmMat.lightMap = lmMat.userData._dayLightMap as THREE.Texture;
            lmMat.lightMapIntensity = (lmMat.userData._dayLightMapIntensity as number) ?? 1;
            lmMat.needsUpdate = true;
          }
        }
      });
    };
    if (mood === "golden") {
      applyLightmap(null, false);
      return;
    }
    if (nightTexRef.current) {
      applyLightmap(nightTexRef.current, true);
      return;
    }
    const loader = new THREE.TextureLoader();
    loader.load(districtAssetUrl(base, NIGHT_LIGHTMAP_FILE), (tex) => {
      if (cancelled) {
        tex.dispose();
        return;
      }
      tex.flipY = false;
      tex.channel = 1;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      nightTexRef.current = tex;
      applyLightmap(tex, true);
    });
    return () => {
      cancelled = true;
    };
  }, [base, mood, root]);
  useEffect(() => () => {
    nightTexRef.current?.dispose();
    nightTexRef.current = null;
  }, []);
  // The guide's landmarks are placed from the objects in this export (world/landmarks.ts).
  useLandmarkFootprints(root);
  // Nothing is drawn until the square's pipelines are compiled (arrivalCompile.ts).
  useArrivalPrecompile(root);
  // Subtle Mediterranean breeze sway on banners, swags and hanging vines (zero extra draw calls).
  const swayTargets = useMemo(() => {
    const targets: { obj: THREE.Object3D; baseZ: number; phase: number }[] = [];
    root.traverse((obj) => {
      if (isWindSwayNode(obj.name)) {
        targets.push({ obj, baseZ: obj.rotation.z, phase: windPhaseFromName(obj.name) });
      }
    });
    return targets;
  }, [root]);
  useFrame(({ clock }) => {
    if (!swayTargets.length) return;
    const t = clock.elapsedTime;
    for (const item of swayTargets) {
      item.obj.rotation.z = item.baseZ + windSwayAngle(t, item.phase);
    }
  });
  // Walking waits until the square has been drawn once (arrivalReady.ts): the first drawn frame's
  // callback runs before that render, the second after it.
  const framesSeen = useRef(0);
  useFrame(() => {
    if (arrivalCompile.active()) return;
    framesSeen.current += 1;
    if (framesSeen.current === 2) arrivalDrawn.set(true);
  });
  useEffect(() => () => arrivalDrawn.set(false), []);
  return (
    <group name={ARRIVAL_ROOT}>
      <primitive object={root} />
      {detail && <PlazaAtmosphere mood={mood} />}
    </group>
  );
}

/** A missing or broken arrival GLB must not take the whole canvas down. */
export class ArrivalBoundary extends Component<{ children: ReactNode; onError: (message: string) => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    this.props.onError(arrivalFailedMessage(error.message));
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/* ---------------------------------------------------------------- dev probe */

const PROBE_INTERVAL_S = 0.25;
const SIGHTLINE_AIM = 0.8; // aim at the upper column (fraction of top_y): the top finial is too thin to hit reliably

export interface ArrivalProbeState {
  loaded: boolean;
  fountainScreen: { x: number; y: number };
  avatarScreen: { minX: number; maxX: number; minY: number; maxY: number } | null;
  /** NDC centre of the cafe awning (A01 left anchor); null when the GLB has no cafe_awning. */
  cafeScreen: { x: number; y: number } | null;
  sightline: string | null;
  alerts: string[];
  /** Live sampler state of the drawn arrival GLB's image textures, and the level they should have. */
  anisotropy: AnisotropyStats & { expected: number; rendererMax: number };
}

const round = (n: number) => +n.toFixed(3);
const CAFE_NODE = "cafe_awning";

function hitName(o: THREE.Object3D): string {
  for (let cur: THREE.Object3D | null = o; cur && cur.name !== ARRIVAL_ROOT; cur = cur.parent) {
    if (cur.name.toLowerCase().startsWith("fountain")) return cur.name;
  }
  return o.name || o.type;
}

function seen(hit: THREE.Intersection) {
  for (let cur: THREE.Object3D | null = hit.object; cur; cur = cur.parent) if (!cur.visible) return false;
  const mats = ([] as THREE.Material[]).concat((hit.object as THREE.Mesh).material ?? []);
  return !mats.every((m) => m.transparent && m.opacity === 0);
}

function visibleAlerts() {
  return Array.from(document.querySelectorAll<HTMLElement>("[role=alert]"))
    .filter((el) => el.offsetParent !== null)
    .map((el) => el.textContent?.trim() ?? "");
}

/**
 * DEV only: window.__nervixArrival for the arrival E2E (composition checks).
 * Updated ~4x per second; nothing here runs in production builds.
 */
export function ArrivalProbe({ fountain }: { fountain: PlazaLayout["fountain"] }) {
  const { camera, scene, gl } = useThree();
  const last = useRef(-Infinity);
  const tools = useMemo(() => ({ ray: new THREE.Raycaster(), box: new THREE.Box3(), v: new THREE.Vector3() }), []);

  useEffect(
    () => () => {
      delete (window as unknown as Record<string, unknown>).__nervixArrival;
    },
    [],
  );

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    // The fiber restarts its clock at 0 whenever the frame loop mode changes (a paused table, a
    // shader precompile): an earlier, larger `last` must not silence the probe until t catches up.
    if (t >= last.current && t - last.current < PROBE_INTERVAL_S) return;
    last.current = t;
    camera.updateMatrixWorld();
    const { ray, box, v } = tools;

    const top = v.set(fountain.x, fountain.topY, fountain.z).project(camera);
    const fountainScreen = { x: round(top.x), y: round(top.y) };

    const player = scene.getObjectByName("player");
    let avatarScreen: ArrivalProbeState["avatarScreen"] = null;
    if (player) {
      box.setFromObject(player);
      const xs: number[] = [];
      const ys: number[] = [];
      for (const cx of [box.min.x, box.max.x]) for (const cy of [box.min.y, box.max.y]) for (const cz of [box.min.z, box.max.z]) {
        v.set(cx, cy, cz).project(camera);
        xs.push(v.x);
        ys.push(v.y);
      }
      avatarScreen = { minX: round(Math.min(...xs)), maxX: round(Math.max(...xs)), minY: round(Math.min(...ys)), maxY: round(Math.max(...ys)) };
    }

    const cafe = scene.getObjectByName(ARRIVAL_ROOT)?.getObjectByName(CAFE_NODE);
    let cafeScreen: ArrivalProbeState["cafeScreen"] = null;
    if (cafe) {
      box.setFromObject(cafe).getCenter(v).project(camera);
      cafeScreen = { x: round(v.x), y: round(v.y) };
    }

    const aim = v.set(fountain.x, fountain.topY * SIGHTLINE_AIM, fountain.z);
    const dir = aim.clone().sub(camera.position).normalize();
    ray.set(camera.position, dir);
    // Sprites raycast against the camera; without it three logs an error and throws.
    ray.camera = camera;
    const first = ray.intersectObjects(scene.children, true).find(seen);

    const arrival = scene.getObjectByName(ARRIVAL_ROOT);
    const rendererMax = rendererMaxAnisotropy(gl as unknown as AnisotropyRenderer);
    const anisotropy = {
      ...(arrival ? anisotropyStats(arrival as unknown as TextureHost) : anisotropyStats({ children: [] })),
      expected: anisotropyLevel(rendererMax),
      rendererMax,
    };
    const state: ArrivalProbeState = {
      loaded: !!arrival?.children.length,
      fountainScreen,
      avatarScreen,
      cafeScreen,
      sightline: first ? hitName(first.object) : null,
      alerts: visibleAlerts(),
      anisotropy,
    };
    (window as unknown as Record<string, unknown>).__nervixArrival = state;
  });

  return null;
}
