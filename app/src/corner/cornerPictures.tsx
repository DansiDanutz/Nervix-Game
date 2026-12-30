/** The corner's view transform, painted sky and baked light picture, shared with the round square. DEV only. */
import { useEffect, useLayoutEffect, useMemo } from "react";
import { useLoader, useThree } from "@react-three/fiber";
import * as THREE from "three";
import skyUrl from "../../../assets/models/nervix_corner_sky.jpg?url";
import { isNodeRenderer } from "../render/nodeKit";
import { installAgxPunchy } from "../scene/agxToneMapping";
import { FACTS } from "./cornerLook";

const SKY_RADIUS = 380;

/** Blender's view of the picture: AgX with the Punchy look (WebGPU's post chain applies the look itself). */
export function CornerTone() {
  const gl = useThree((s) => s.gl);
  useLayoutEffect(() => {
    gl.toneMapping = !isNodeRenderer(gl) && installAgxPunchy() ? THREE.CustomToneMapping : THREE.AgXToneMapping;
    gl.toneMappingExposure = FACTS.exposure;
  }, [gl]);
  return null;
}

/** The look test's sky as a dome, so it goes through the same view transform as the buildings. */
export function CornerSky() {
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

/** A baked light picture, on the second set of texture coordinates. */
export function useLightPicture(url: string) {
  const map = useLoader(THREE.TextureLoader, url);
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
