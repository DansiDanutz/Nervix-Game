/**
 * M4: scaffolding and a "Coming soon" sign on every plot a member holds, until
 * the shop opens. Placed by the house layer (<MerchantHouses> mounts
 * <ConstructionSites>); the sites come from the world directory read
 * (constructionSiteStore), so no extra fetch and no scene-shell prop.
 * Plain meshes and one canvas texture per site; nothing here is enterable.
 * In DEV, window.__nervixConstruction lists the sites actually mounted in the
 * scene (E2E): each entry is written by the mounted group itself, with its
 * part count, whether the sign texture was painted (and its text), and whether
 * the group and all its ancestors are visible.
 */
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import * as THREE from "three";
import type { SlicePlot } from "../world/houseDirectory";
import {
  COMING_SOON, constructionSiteName, constructionSiteStore, scaffoldLayout, sitesOnPlots, type Box,
} from "../world/constructionSites";

const LAYOUT = scaffoldLayout();
const SIGN_PX = Object.freeze({ width: 512, height: 256 });
const COLOURS = Object.freeze({ pole: "#8d939b", plank: "#b88a55", board: "#f4ead2", ink: "#3b2f25", accent: "#d9822b" });

function paintSign(): THREE.CanvasTexture | null {
  const canvas = document.createElement("canvas");
  canvas.width = SIGN_PX.width;
  canvas.height = SIGN_PX.height;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = COLOURS.board;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = COLOURS.accent;
  for (let x = -canvas.height; x < canvas.width; x += 56) {
    g.beginPath();
    g.moveTo(x, 28);
    g.lineTo(x + 28, 0);
    g.lineTo(x + 56, 0);
    g.lineTo(x + 28, 28);
    g.fill();
  }
  g.fillStyle = COLOURS.ink;
  g.textAlign = "center";
  g.font = "bold 72px system-ui, sans-serif";
  g.fillText(COMING_SOON.title, canvas.width / 2, 132);
  g.font = "32px system-ui, sans-serif";
  g.fillText(COMING_SOON.subtitle, canvas.width / 2, 196);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function Part({ part, color, roll = 0 }: { part: Box; color: string; roll?: number }) {
  return (
    <mesh position={part.position as [number, number, number]} rotation={[0, 0, roll]} castShadow receiveShadow raycast={() => null}>
      <boxGeometry args={part.size as [number, number, number]} />
      <meshStandardMaterial color={color} roughness={0.8} metalness={color === COLOURS.pole ? 0.5 : 0} />
    </mesh>
  );
}

interface DrawnSite {
  readonly plotId: string;
  readonly propertyId: string;
  readonly parts: number;
  readonly sign: string | null;
  readonly visible: boolean;
}

/** DEV only: what is mounted now, keyed by plot. */
const mounted = new Map<string, DrawnSite>();

function publishDebug() {
  if (!import.meta.env.DEV) return;
  (window as unknown as Record<string, unknown>).__nervixConstruction = Object.freeze([...mounted.values()]);
}

function shownInScene(object: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

function Site({ plot, propertyId }: { plot: SlicePlot; propertyId: string }) {
  const texture = useMemo(paintSign, []);
  const group = useRef<THREE.Group>(null);
  useEffect(() => () => texture?.dispose(), [texture]);
  useEffect(() => {
    const node = group.current;
    if (!import.meta.env.DEV || !node) return undefined;
    mounted.set(plot.id, Object.freeze({
      plotId: plot.id, propertyId, parts: node.children.length, sign: texture ? COMING_SOON.title : null, visible: shownInScene(node),
    }));
    publishDebug();
    return () => {
      mounted.delete(plot.id);
      publishDebug();
    };
  }, [plot.id, propertyId, texture]);
  const { board, posts } = LAYOUT.sign;
  return (
    <group ref={group} name={constructionSiteName(plot.id)} position={[plot.door.x, 0, plot.door.z]} rotation={[0, plot.door.yaw, 0]} userData={{ propertyId }}>
      {LAYOUT.poles.map((p, i) => <Part key={`pole${i}`} part={p} color={COLOURS.pole} />)}
      {LAYOUT.planks.map((p, i) => <Part key={`plank${i}`} part={p} color={COLOURS.plank} />)}
      {LAYOUT.braces.map((b, i) => <Part key={`brace${i}`} part={b} roll={b.roll} color={COLOURS.pole} />)}
      {posts.map((p, i) => <Part key={`post${i}`} part={p} color={COLOURS.plank} />)}
      <mesh position={board.position as [number, number, number]} castShadow raycast={() => null}>
        <boxGeometry args={board.size as [number, number, number]} />
        <meshStandardMaterial attach="material-0" color={COLOURS.board} />
        <meshStandardMaterial attach="material-1" color={COLOURS.board} />
        <meshStandardMaterial attach="material-2" color={COLOURS.board} />
        <meshStandardMaterial attach="material-3" color={COLOURS.board} />
        <meshStandardMaterial attach="material-4" map={texture} color="#ffffff" roughness={0.7} />
        <meshStandardMaterial attach="material-5" color={COLOURS.board} />
      </mesh>
    </group>
  );
}

/** One scaffold per held plot in this layout (including plots Blender already built: it stands in front of the facade). */
export function ConstructionSites({ plots }: { plots: readonly SlicePlot[] }) {
  const sites = useSyncExternalStore(constructionSiteStore.subscribe, constructionSiteStore.get, constructionSiteStore.get);
  const pairs = useMemo(() => sitesOnPlots(sites, plots), [sites, plots]);
  useEffect(publishDebug, [pairs]);
  return (
    <group name="construction_sites">
      {pairs.map(({ site, plot }) => <Site key={site.propertyId} plot={plot} propertyId={site.propertyId} />)}
    </group>
  );
}
