/**
 * DEV only (?view=corner, main.tsx): walk around the cafe corner look test under its baked late
 * afternoon light. It uses the game's renderer, post chain and player, and none of the live square:
 * no account, no other players, no server state. The production build does not contain it.
 */
import { Suspense, useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import modelUrl from "../../../assets/models/nervix_corner_cafe.glb?url";
import lightUrl from "../../../assets/models/nervix_corner_light.jpg?url";
import skyUrl from "../../../assets/models/nervix_corner_sky.jpg?url";
import factsText from "../../../assets/models/nervix_corner.json?raw";
import { PlayerController } from "../player/PlayerController";
import { createRenderer } from "../render/createRenderer";
import { isNodeRenderer } from "../render/nodeKit";
import { useQuality } from "../render/qualityStore";
import { useAnisotropy } from "../render/useTextureAnisotropy";
import { sharpenTextures } from "../render/textureAnisotropy";
import { installAgxPunchy } from "../scene/agxToneMapping";
import { ArrivalAmbientOcclusion } from "../scene/ArrivalAmbientOcclusion";
import { arrivalCompile, canvasFrameloop } from "../scene/arrivalCompile";
import { ARRIVAL_ROOT } from "../scene/ArrivalSquare";
import { ContactShadowSun } from "../scene/ContactShadow";
import type { PlazaLighting } from "../scene/slice";
import { CORNER_SPAWN, floorAt, parseCornerFacts, tallObstacles } from "./cornerFacts";
import { dressCorner, hexOf, reflectCorner } from "./cornerMaterials";

const FACTS = parseCornerFacts(factsText);
const BLOCKERS = tallObstacles(FACTS);
const FAR = 420;
const SKY_RADIUS = 380;
/** A thin warm veil on the far hills only; the corner itself stays clear. */
const HAZE = Object.freeze({ near: 55, far: 620 });
/** Light for what is not baked: the player, glass and lamp frames. The ground is the sunlit paving. */
const FILL = Object.freeze({ sky: "#b9b4e0", ground: "#d9a27c", intensity: 1.5 });
/** The pool mirrors pale stone as much as sky; falling water is nearly clear. */
const POOL_MIRROR = "#9dbdb8";
const FALLING_WATER = "#c9dcdc";
const NO_MARKERS: never[] = [];
const ignore = () => undefined;
const groundAt = (x: number, z: number) => floorAt(FACTS.floors, x, z);

/** The corner's light in the shape the game's post chain reads. */
const LIGHTING: PlazaLighting = {
  background: hexOf(FACTS.sky.horizon),
  fog: { color: hexOf(FACTS.sky.horizon), ...HAZE },
  sun: { position: [...FACTS.sun.toward], color: hexOf(FACTS.sun.colour), intensity: FACTS.sun.strength },
  hemisphere: { ...FILL },
  view: { toneMapping: "agx", exposure: FACTS.exposure, look: "punchy" },
};

/** Blender's view of the picture: AgX with the Punchy look (WebGPU's post chain applies the look itself). */
function View() {
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => {
    gl.toneMapping = !isNodeRenderer(gl) && installAgxPunchy() ? THREE.CustomToneMapping : THREE.AgXToneMapping;
    gl.toneMappingExposure = FACTS.exposure;
  }, [gl]);
  return null;
}

/** The look test's sky as a dome, so it goes through the same view transform as the buildings. */
function Sky() {
  const map = useLoader(THREE.TextureLoader, skyUrl);
  const picture = useMemo(() => {
    const own = map.clone();
    own.colorSpace = THREE.SRGBColorSpace;
    own.needsUpdate = true;
    return own;
  }, [map]);
  useEffect(() => () => picture.dispose(), [picture]);
  return (
    <mesh rotation={[0, -Math.PI / 2, 0]} scale={[-1, 1, 1]} renderOrder={-1} frustumCulled={false}>
      <sphereGeometry args={[SKY_RADIUS, 48, 24]} />
      <meshBasicMaterial map={picture} side={THREE.DoubleSide} fog={false} depthWrite={false} />
    </mesh>
  );
}

function useLightPicture() {
  const map = useLoader(THREE.TextureLoader, lightUrl);
  const light = useMemo(() => {
    const own = map.clone();
    own.flipY = false;
    own.channel = 1;
    own.colorSpace = THREE.SRGBColorSpace;
    // No smaller copies: neighbouring pieces of the picture would run into each other.
    own.generateMipmaps = false;
    own.minFilter = THREE.LinearFilter;
    own.needsUpdate = true;
    return own;
  }, [map]);
  useEffect(() => () => light.dispose(), [light]);
  return light;
}

function Corner() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const model = useGLTF(modelUrl);
  const light = useLightPicture();
  const anisotropy = useAnisotropy();
  const time = useMemo(() => ({ value: 0 }), []);
  const { root, look } = useMemo(() => {
    const root = model.scene.clone(true);
    sharpenTextures(root, anisotropy);
    const water = { time, center: [FACTS.fountain.x, FACTS.fountain.z] as [number, number], sky: POOL_MIRROR, fallColor: FALLING_WATER, sunDirection: [...FACTS.sun.toward] as [number, number, number], sunColor: hexOf(FACTS.sun.colour) };
    const look = dressCorner(root, light, FACTS, water, gl);
    // Read by the post chain: this much of the scene already holds its own contact shadows.
    root.userData = { arrivalMaterials: { bakedFraction: 1, detailed: 0 } };
    return { root, look };
  }, [model, light, anisotropy, time, gl]);
  useEffect(() => () => look.materials.forEach((m) => m.dispose()), [look]);
  useEffect(() => {
    const target = reflectCorner(gl, scene, look);
    if (import.meta.env.DEV) Object.assign(window, { __nervixCorner: { ready: true } });
    return () => target.dispose();
  }, [gl, scene, look]);
  useFrame((_, delta) => {
    time.value += delta;
  });
  return <group name={ARRIVAL_ROOT}><primitive object={root} /></group>;
}

function DevHook() {
  useFrame(({ gl, scene, camera }) => {
    Object.assign(window, { __nervix: gl, __nervixScene: { scene, camera } });
  });
  return null;
}

export default function CornerView() {
  const quality = useQuality();
  const compiling = useSyncExternalStore(arrivalCompile.subscribe, arrivalCompile.active);
  return (
    <Canvas
      frameloop={canvasFrameloop(false, compiling)}
      style={{ position: "fixed", inset: 0, touchAction: "none" }}
      dpr={[1, quality.settings.maxDpr]}
      gl={createRenderer}
      camera={{ fov: 55, near: 0.1, far: FAR }}>
      <ContactShadowSun.Provider value={FACTS.sun.toward}>
        <View />
        <fog attach="fog" args={[LIGHTING.fog.color, HAZE.near, HAZE.far]} />
        <directionalLight position={[...FACTS.sun.toward]} color={LIGHTING.sun.color} intensity={FACTS.sun.strength} />
        <hemisphereLight color={FILL.sky} groundColor={FILL.ground} intensity={FILL.intensity} />
        <ArrivalAmbientOcclusion lighting={LIGHTING} />
        <Suspense fallback={null}>
          <Sky />
          <Corner />
        </Suspense>
        <PlayerController
          markers={NO_MARKERS} onNearby={ignore} spawn={CORNER_SPAWN} placeKind="plaza" groundAt={groundAt}
          bounds={FACTS.bounds} obstacles={FACTS.obstacles} cameraBlockers={BLOCKERS} />
        <DevHook />
      </ContactShadowSun.Provider>
    </Canvas>
  );
}
