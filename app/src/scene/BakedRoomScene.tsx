/**
 * A room whose light was baked in Blender (world/bakedRooms.ts): surfaces show picture x baked light
 * and take no runtime light, brass reflects a small panorama of the room, and only people and
 * products are lit here. The merchant's name is drawn on the wall screen, never baked.
 */
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useGLTF, useTexture } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import type { BakedRoom } from "../world/bakedRooms";
import { useSharpTextures } from "../render/useTextureAnisotropy";

const DIR = "/kits/rooms";
const METAL = 0.5;
/** three divides a light map by pi; the picture holds the light itself. */
const LIGHT_GAIN = Math.PI;
const NAME_PX = Object.freeze({ w: 1024, h: 554 });
const FIGURE_LIGHT = Object.freeze({
  sky: "#fff1dc", ground: "#b8764a", fill: 1.15,
  window: Object.freeze({ at: [6, 5.5, 1.5] as const, colour: "#ffd9a8", intensity: 1.7 }),
});

function dress(src: THREE.MeshStandardMaterial, light: THREE.Texture, reflection: THREE.Texture, scale: number): THREE.Material {
  if (src.metalness >= METAL) {
    const metal = src.clone();
    metal.envMap = reflection;
    metal.envMapIntensity = 1.5;
    return metal;
  }
  if (src.name === "room_glow") return new THREE.MeshBasicMaterial({ name: src.name, color: new THREE.Color("#ffd48a").multiplyScalar(2.2) });
  if (src.name === "room_view") return new THREE.MeshBasicMaterial({ name: src.name, map: src.emissiveMap ?? src.map, color: new THREE.Color(1.25, 1.2, 1.12), side: THREE.DoubleSide });
  if (src.name === "room_lens") return new THREE.MeshBasicMaterial({ name: src.name, color: "#eaf4f2", transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
  return new THREE.MeshBasicMaterial({
    name: src.name, color: src.color, map: src.map, lightMap: light, lightMapIntensity: scale * LIGHT_GAIN,
    // Cut-out leaves, never blended: they need no sorting.
    alphaTest: src.transparent || src.alphaTest > 0 ? 0.45 : 0, side: THREE.DoubleSide,
  });
}

/** The merchant's name in ink on the screen's cream. */
function nameTexture(name: string, line: string, accent: string): THREE.CanvasTexture | null {
  const canvas = document.createElement("canvas");
  canvas.width = NAME_PX.w;
  canvas.height = NAME_PX.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let size = 132;
  const font = (px: number) => `700 ${px}px Georgia, "Times New Roman", serif`;
  ctx.font = font(size);
  while (size > 40 && ctx.measureText(name).width > NAME_PX.w * 0.84) ctx.font = font((size -= 6));
  ctx.fillStyle = "#4a2415";
  ctx.fillText(name, NAME_PX.w / 2, NAME_PX.h * 0.25);
  ctx.fillStyle = accent;
  ctx.fillRect(NAME_PX.w / 2 - 110, NAME_PX.h * 0.4, 220, 6);
  ctx.font = 'italic 52px Georgia, "Times New Roman", serif';
  ctx.fillStyle = "#6b4226";
  ctx.fillText(line, NAME_PX.w / 2, NAME_PX.h * 0.51);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function WallScreen({ room, name, accent }: { room: BakedRoom; name: string; accent: string }) {
  const map = useMemo(() => nameTexture(name, room.screen.line, accent), [name, room, accent]);
  useEffect(() => () => map?.dispose(), [map]);
  if (!map) return null;
  return (
    <mesh name="room_screen_name" position={room.screen.centre as [number, number, number]} raycast={() => null}>
      <planeGeometry args={room.screen.size as [number, number]} />
      <meshBasicMaterial map={map} transparent depthWrite={false} />
    </mesh>
  );
}

export function BakedRoomScene({ room, name, accent }: { room: BakedRoom; name: string; accent: string }) {
  const { scene } = useGLTF(`${DIR}/${room.glb}`);
  const [lightSource, reflectionSource] = useTexture([`${DIR}/${room.light}`, `${DIR}/${room.reflection}`]);
  const invalidate = useThree((s) => s.invalidate);
  useSharpTextures(scene);
  const made = useMemo(() => {
    const light = lightSource.clone();
    light.flipY = false;
    light.channel = 1;
    light.colorSpace = THREE.SRGBColorSpace;
    light.needsUpdate = true;
    const reflection = reflectionSource.clone();
    reflection.mapping = THREE.EquirectangularReflectionMapping;
    reflection.colorSpace = THREE.SRGBColorSpace;
    reflection.needsUpdate = true;
    const materials = new Map<THREE.Material, THREE.Material>();
    const root = scene.clone(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.material as THREE.MeshStandardMaterial;
      if (!materials.has(src)) materials.set(src, dress(src, light, reflection, room.lightScale));
      mesh.material = materials.get(src)!;
      mesh.raycast = () => {};
    });
    return { root, dispose: () => [light, reflection, ...materials.values()].forEach((x) => x.dispose()) };
  }, [scene, lightSource, reflectionSource, room]);
  useEffect(() => {
    invalidate();
    return () => made.dispose();
  }, [made, invalidate]);
  return (
    <>
      <primitive object={made.root} />
      <WallScreen room={room} name={name} accent={accent} />
      <hemisphereLight intensity={FIGURE_LIGHT.fill} color={FIGURE_LIGHT.sky} groundColor={FIGURE_LIGHT.ground} />
      <directionalLight position={FIGURE_LIGHT.window.at as unknown as [number, number, number]} intensity={FIGURE_LIGHT.window.intensity} color={FIGURE_LIGHT.window.colour} />
    </>
  );
}
