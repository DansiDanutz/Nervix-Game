import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { EXIT_DAYLIGHT, SALON_WINDOWS, SUN_PATCH, sunPatch, type Corner } from "./salonLook";

/** A soft-edged gradient (bright at the window, fading into the room) shared by every patch and shaft. */
function patchTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const along = ctx.createLinearGradient(0, 0, 0, size);
  along.addColorStop(0, "rgba(255,255,255,1)");
  along.addColorStop(0.75, "rgba(255,255,255,0.55)");
  along.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = along;
  ctx.fillRect(0, 0, size, size);
  // Feather the long edges so the patch reads as light, not a painted rug.
  ctx.globalCompositeOperation = "destination-in";
  const across = ctx.createLinearGradient(0, 0, size, 0);
  across.addColorStop(0, "rgba(0,0,0,0)");
  across.addColorStop(0.15, "rgba(0,0,0,1)");
  across.addColorStop(0.85, "rgba(0,0,0,1)");
  across.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = across;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A quad through four points; v runs from the first edge (0: at the window) to the second (1). */
function quad(points: readonly THREE.Vector3[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(points.flatMap((p) => [p.x, p.y, p.z]), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]);
  g.computeVertexNormals();
  return g;
}

const floor = ([x, z]: Corner) => new THREE.Vector3(x, SUN_PATCH.lift, z);

/** Warm sun patches under the salon's west windows, and the faint shafts that reach them. */
export function SunPatches() {
  const texture = useMemo(patchTexture, []);
  const parts = useMemo(() => SALON_WINDOWS.centresZ.flatMap((z) => {
    const [a, b, c, d] = sunPatch(z).map(floor);
    const { wallX, width, sillY, litTopY } = SALON_WINDOWS;
    const glass = (y: number, dz: number) => new THREE.Vector3(wallX + 0.05, y, z + dz);
    const half = width / 2;
    // Shaft: the lit glass band, from the top transom down along the sun to the patch's far edge.
    return [
      { geometry: quad([a, b, c, d]), opacity: SUN_PATCH.floorOpacity },
      { geometry: quad([glass(litTopY, -half), glass(litTopY, half), c, d]), opacity: SUN_PATCH.shaftOpacity },
      { geometry: quad([glass(sillY, -half), glass(sillY, half), b, a]), opacity: SUN_PATCH.shaftOpacity },
    ];
  }), []);
  useEffect(() => () => {
    texture.dispose();
    for (const p of parts) p.geometry.dispose();
  }, [texture, parts]);

  return (
    <group name="salon_sun_patches">
      {parts.map((p, i) => (
        <mesh key={i} geometry={p.geometry} renderOrder={2}>
          <meshBasicMaterial
            map={texture}
            color={SUN_PATCH.colour}
            transparent
            opacity={p.opacity}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  );
}

/** A vertical warm gradient, top to bottom, for the daylight past the entrance. */
function daylightTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, EXIT_DAYLIGHT.top);
  g.addColorStop(1, EXIT_DAYLIGHT.bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The plaza's daylight, seen through the salon's entrance doorway. */
export function ExitDaylight({ x }: { x: number }) {
  const texture = useMemo(daylightTexture, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh name="salon_exit_daylight" position={[x, EXIT_DAYLIGHT.height / 2, EXIT_DAYLIGHT.z]} rotation={[0, Math.PI, 0]}>
      <planeGeometry args={[EXIT_DAYLIGHT.width, EXIT_DAYLIGHT.height]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  );
}
