/**
 * DEV only (?view=corner, main.tsx): walk around the cafe corner look test under its baked late
 * afternoon light. It uses the game's renderer, post chain and player, and none of the live square:
 * no account, no other players, no server state. The production build does not contain it.
 */
import { Suspense, useEffect, useMemo, useSyncExternalStore } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import modelUrl from "../../../assets/models/nervix_corner_cafe.glb?url";
import lightUrl from "../../../assets/models/nervix_corner_light.jpg?url";
import { PlayerController } from "../player/PlayerController";
import { createRenderer } from "../render/createRenderer";
import { useQuality } from "../render/qualityStore";
import { useAnisotropy } from "../render/useTextureAnisotropy";
import { sharpenTextures } from "../render/textureAnisotropy";
import { ArrivalAmbientOcclusion } from "../scene/ArrivalAmbientOcclusion";
import { arrivalCompile, canvasFrameloop } from "../scene/arrivalCompile";
import { ARRIVAL_ROOT } from "../scene/ArrivalSquare";
import { ContactShadowSun } from "../scene/ContactShadow";
import { CORNER_SPAWN, floorAt, tallObstacles } from "./cornerFacts";
import { FACTS, FILL, HAZE, LIGHTING, waterLook } from "./cornerLook";
import { dressCorner, reflectCorner } from "./cornerMaterials";
import { CornerSky, CornerTone, useLightPicture } from "./cornerPictures";

const BLOCKERS = tallObstacles(FACTS);
const FAR = 420;
const NO_MARKERS: never[] = [];
const ignore = () => undefined;
const groundAt = (x: number, z: number) => floorAt(FACTS.floors, x, z);

function Corner() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const model = useGLTF(modelUrl);
  const light = useLightPicture(lightUrl);
  const anisotropy = useAnisotropy();
  const time = useMemo(() => ({ value: 0 }), []);
  const { root, look } = useMemo(() => {
    const root = model.scene.clone(true);
    sharpenTextures(root, anisotropy);
    const water = waterLook(time, FACTS.fountain);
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
        <CornerTone />
        <fog attach="fog" args={[LIGHTING.fog.color, HAZE.near, HAZE.far]} />
        <directionalLight position={[...FACTS.sun.toward]} color={LIGHTING.sun.color} intensity={FACTS.sun.strength} />
        <hemisphereLight color={FILL.sky} groundColor={FILL.ground} intensity={FILL.intensity} />
        <ArrivalAmbientOcclusion lighting={LIGHTING} />
        <Suspense fallback={null}>
          <CornerSky />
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
