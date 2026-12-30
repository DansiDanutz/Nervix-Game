/** The painted sky and distant hills around the round square. DEV only, like the square. */
import { Suspense, useEffect, useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import * as THREE from "three";
import { hillStrips, skyDome, type Surface } from "./backdrop";
import type { Detail } from "./squareDetail";
import { BACKDROP_LIGHT, backdropUrl } from "./squareFiles";

const SKY_LIGHT = new THREE.Color().setScalar(BACKDROP_LIGHT.sky);
const HILLS_LIGHT = new THREE.Color().setScalar(BACKDROP_LIGHT.hills);

const SKY_NAME = "square_sky";
/** The painting is stored bright enough to look right on screen; as a light on gold and lamp frames that would be far too much. */
const IN_REFLECTIONS = 0.22;

/** Runs `capture` with the sky as bright as the one the square's light was baked under. */
export function underSoftSky<T>(scene: THREE.Object3D, capture: () => T): T {
  const skies: THREE.MeshBasicMaterial[] = [];
  scene.traverse((o) => { if (o.name === SKY_NAME) skies.push((o as THREE.Mesh).material as THREE.MeshBasicMaterial); });
  const before = skies.map((m) => m.color.clone());
  skies.forEach((m) => m.color.multiplyScalar(IN_REFLECTIONS));
  try {
    return capture();
  } finally {
    skies.forEach((m, i) => m.color.copy(before[i]));
  }
}

function useSurface(make: () => Surface): THREE.BufferGeometry {
  const geometry = useMemo(() => {
    const { positions, uvs, colours, indices } = make();
    const own = new THREE.BufferGeometry();
    own.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    own.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    own.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
    own.setIndex(indices);
    return own;
  }, [make]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

function usePainting(url: string): THREE.Texture {
  const loaded = useLoader(THREE.TextureLoader, url);
  const painting = useMemo(() => {
    const own = loaded.clone();
    own.colorSpace = THREE.SRGBColorSpace;
    own.wrapS = THREE.RepeatWrapping;
    own.needsUpdate = true;
    return own;
  }, [loaded]);
  useEffect(() => () => painting.dispose(), [painting]);
  return painting;
}

function Sky({ url }: { url: string }) {
  const geometry = useSurface(skyDome);
  const map = usePainting(url);
  return (
    <mesh name={SKY_NAME} geometry={geometry} renderOrder={-1} frustumCulled={false} raycast={() => null}>
      <meshBasicMaterial map={map} color={SKY_LIGHT} side={THREE.DoubleSide} fog={false} depthWrite={false} />
    </mesh>
  );
}

function Hills({ url }: { url: string }) {
  const geometry = useSurface(hillStrips);
  const map = usePainting(url);
  return (
    <mesh geometry={geometry} frustumCulled={false} raycast={() => null}>
      <meshBasicMaterial map={map} color={HILLS_LIGHT} vertexColors transparent side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  );
}

/** `later`: the size to load once the player can walk; until then a few pixels of the sky stand in. */
export function Backdrop({ later, centre }: { later: Detail | null; centre: { x: number; z: number } }) {
  const first = <Sky url={backdropUrl("sky_first")} />;
  return (
    <group position={[centre.x, 0, centre.z]}>
      {later ? <Suspense fallback={first}><Sky url={backdropUrl("sky", later)} /></Suspense> : first}
      {later && <Suspense fallback={null}><Hills url={backdropUrl("hills", later)} /></Suspense>}
    </group>
  );
}
