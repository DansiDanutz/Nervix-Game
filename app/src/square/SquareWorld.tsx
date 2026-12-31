/**
 * DEV only (?view=square): the round square's walkable first version. The game around it is the real
 * one (App, doors, quests, other players); only the drawn world is new. The heart and the paving come
 * first; the houses, the arcade and the casino follow once those are on screen.
 */
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { FACTS, FILL, HAZE, LIGHTING, waterLook } from "../corner/cornerLook";
import { dressCorner, reflectCorner } from "../corner/cornerMaterials";
import { useLightPicture } from "../corner/cornerPictures";
import { usePrefetchedGLTF } from "../loading/usePrefetchedGLTF";
import { useQuality, qualityStore } from "../render/qualityStore";
import { sharpenTextures } from "../render/textureAnisotropy";
import { useAnisotropy } from "../render/useTextureAnisotropy";
import { ARRIVAL_ROOT, arrivalUrl } from "../scene/ArrivalSquare";
import { useArrivalMaterials } from "../scene/arrivalMaterials";
import { arrivalCompile } from "../scene/arrivalCompile";
import { arrivalDrawn } from "../scene/arrivalReady";
import { footprintFromBox, landmarkFootprints, NO_FOOTPRINTS } from "../scene/landmarkFootprints";
import { ARRIVAL_MATERIAL_GRADE } from "../scene/materialGrade";
import { useLitClone } from "../scene/metalReflection";
import { Pedestrians } from "../scene/Pedestrians";
import { PLAZA_WALKERS, TOWN_GUIDE } from "../scene/plazaWalkers";
import type { PlazaLayout } from "../scene/slice";
import { TownGuide } from "../scene/TownGuide";
import { useArrivalPrecompile } from "../scene/useArrivalPrecompile";
import { squareDevice } from "./device";
import { Backdrop, underSoftSky } from "./PaintedBackdrop";
import { SQUARE } from "./loadSquare";
import { firstTier, laterDetail, type Detail } from "./squareDetail";
import { placeWalker } from "./squareFacts";
import { CUTOUTS, lightScale, lightUrl, modelUrl, pictureOf, pictureUrls, type Section } from "./squareFiles";

const AT = Object.freeze([SQUARE.corner.x, 0, SQUARE.corner.z] as const);
const WALKERS = Object.freeze(PLAZA_WALKERS.map(placeWalker));
const GUIDE = placeWalker(TOWN_GUIDE);
/** Open paving between the cafe and the fountain, where the corner's own reflection is captured. */
const MIRROR_AT = new THREE.Vector3(AT[0] + 2.6, 1, AT[2] + 9.5);
/** The casino's light was baked for the live square's darker picture. */
const CASINO_LIGHT = 1.6;
const PERRON = "casino_perron_W";
const NEW_CASINO = SQUARE.casino === "casino_front";
const LATER: readonly Section[] = Object.freeze(NEW_CASINO ? ["houses", "north", "casino_front"] : ["houses", "north"]);
/** Ends just behind the houses: from there on the painted hills go down below it, so no bare field shows over the low walls. */
const FAR_GROUND = Object.freeze({ radius: 72, y: -0.06, colour: "#8f7350" });
const CUT_AT = 0.5;

type Pictures = Readonly<Record<string, THREE.Texture>>;

function usePictures(detail: Detail): Pictures {
  const urls = useMemo(() => pictureUrls(detail), [detail]);
  const loaded = useLoader(THREE.TextureLoader, Object.values(urls));
  const pictures = useMemo(() => Object.fromEntries(Object.keys(urls).map((name, i) => {
    const own = loaded[i].clone();
    own.flipY = false;
    own.wrapS = own.wrapT = THREE.RepeatWrapping;
    own.colorSpace = name.endsWith("_normal") ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    own.needsUpdate = true;
    return [name, own];
  })), [urls, loaded]);
  useEffect(() => () => Object.values(pictures).forEach((p) => p.dispose()), [pictures]);
  return pictures;
}

/** A copy of the exported scene whose materials carry the shared pictures. */
function withPictures(scene: THREE.Object3D, pictures: Pictures): THREE.Object3D {
  const root = scene.clone(true);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const own = (mesh.material as THREE.MeshStandardMaterial).clone();
    const name = pictureOf(own.name);
    if (mesh.geometry.getAttribute("uv")) own.map = pictures[name];
    own.normalMap = pictures[`${name}_normal`] ?? null;
    if (CUTOUTS.has(name)) {
      own.alphaTest = CUT_AT;
      own.transparent = false;
    }
    mesh.material = own;
  });
  return root;
}

function useDressed(scene: THREE.Object3D, section: Section, detail: Detail, pictures: Pictures) {
  const gl = useThree((s) => s.gl);
  const anisotropy = useAnisotropy();
  const light = useLightPicture(lightUrl(section, detail));
  const time = useMemo(() => ({ value: 0 }), []);
  const dressed = useMemo(() => {
    const root = withPictures(scene, pictures);
    sharpenTextures(root, anisotropy);
    const facts = { ...FACTS, light: { scale: lightScale(section), encoding: "srgb" as const } };
    const look = dressCorner(root, light, facts, waterLook(time, SQUARE.fountain), gl, detail === "full");
    // Read by the post chain: this much of the scene already holds its own contact shadows.
    root.userData = { arrivalMaterials: { bakedFraction: 1, detailed: 0 } };
    return { root, look };
  }, [scene, pictures, anisotropy, light, section, time, gl, detail]);
  useEffect(() => () => dressed.look.materials.forEach((m) => m.dispose()), [dressed]);
  useFrame((_, delta) => {
    time.value += delta;
  });
  return dressed;
}

interface SectionProps { section: Section; detail: Detail; pictures: Pictures; mirror: THREE.Texture | null }

/** Metals show the one captured surrounding; a section that loads later joins in. */
function useMirror(metals: readonly THREE.MeshStandardMaterial[], mirror: THREE.Texture | null) {
  useLayoutEffect(() => {
    if (!mirror) return;
    for (const metal of metals) {
      metal.envMap = mirror;
      metal.needsUpdate = true;
    }
  }, [metals, mirror]);
}

function SquareSection({ section, detail, pictures, mirror }: SectionProps) {
  const model = useGLTF(modelUrl(section, detail));
  const { root, look } = useDressed(model.scene, section, detail, pictures);
  useMirror(look.metals, mirror);
  return <primitive object={root} />;
}

/** The fountain and the cafe corner: the first picture, so nothing is drawn before its shaders exist. */
function Heart({ url, detail, pictures, onMirror }: { url: string; detail: Detail; pictures: Pictures; onMirror: (t: THREE.Texture) => void }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const { root, look } = useDressed(usePrefetchedGLTF(url).scene, "heart", detail, pictures);
  useArrivalPrecompile(root);
  useEffect(() => {
    const target = underSoftSky(scene, () => reflectCorner(gl, scene, look, MIRROR_AT));
    onMirror(target.texture);
    return () => target.dispose();
  }, [gl, scene, look, onMirror]);
  const frames = useRef(0);
  useFrame(() => {
    if (arrivalCompile.active()) return;
    frames.current += 1;
    if (frames.current === 2) arrivalDrawn.set(true); // the second callback runs after the first drawn picture
  });
  useEffect(() => () => arrivalDrawn.set(false), []);
  return <primitive object={root} />;
}

/** The way back: today's casino front (square_plan.CASINO = "casino"), taken out of the live square's model with the light it was baked with. */
function Casino({ detail }: { detail: Detail }) {
  const model = useGLTF(modelUrl("casino", detail));
  const root = useLitClone(model.scene, FILL.sky, FILL.ground, ARRIVAL_MATERIAL_GRADE);
  useArrivalMaterials(root, {
    center: [SQUARE.fountain.x, SQUARE.fountain.z], sky: LIGHTING.background, sunDirection: [...FACTS.sun.toward], sunColor: LIGHTING.sun.color, detail: detail === "full",
  });
  useEffect(() => {
    const lit = new Set<THREE.MeshStandardMaterial>();
    root.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (material?.lightMap) lit.add(material);
    });
    lit.forEach((m) => { m.lightMapIntensity *= CASINO_LIGHT; });
    const steps = root.getObjectByName(PERRON);
    if (steps) {
      const { min, max } = new THREE.Box3().setFromObject(steps);
      landmarkFootprints.set({ ...SQUARE.seals, [PERRON]: footprintFromBox(min, max) });
    }
    return () => lit.forEach((m) => { m.lightMapIntensity /= CASINO_LIGHT; });
  }, [root]);
  return <primitive object={root} />;
}

function Light() {
  return (
    <>
      <fog attach="fog" args={[LIGHTING.fog.color, HAZE.near, HAZE.far]} />
      <directionalLight position={[...FACTS.sun.toward]} color={LIGHTING.sun.color} intensity={FACTS.sun.strength} />
      <hemisphereLight color={FILL.sky} groundColor={FILL.ground} intensity={FILL.intensity} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[AT[0], FAR_GROUND.y, AT[2]]} raycast={() => null}>
        <circleGeometry args={[FAR_GROUND.radius, 64]} />
        <meshBasicMaterial color={FAR_GROUND.colour} />
      </mesh>
    </>
  );
}

type Pin = { from: readonly [number, number, number]; to: readonly [number, number, number] };

/** Holds the camera where a picture asks for it. Mounted late, so it runs after the player's camera. */
function PinnedCamera() {
  useFrame(({ camera }) => {
    const pin = (window as unknown as { __nervixPin?: Pin }).__nervixPin;
    if (!pin) return;
    camera.position.set(...pin.from);
    camera.lookAt(...pin.to);
    camera.updateMatrixWorld();
  });
  return null;
}

export default function SquareWorld({ plaza, base }: { plaza: PlazaLayout; base: string }) {
  const { device, detail } = squareDevice();
  const pictures = usePictures(detail);
  const drawn = useSyncExternalStore(arrivalDrawn.subscribe, arrivalDrawn.get);
  const { tier } = useQuality();
  const [mirror, setMirror] = useState<THREE.Texture | null>(null);
  // Decided once, when the later sections start: a change while walking would load everything twice.
  const later = useRef<Detail | null>(null);
  if (drawn && !later.current) later.current = laterDetail(detail, tier);
  useEffect(() => {
    qualityStore.setGuard(firstTier(device));
    landmarkFootprints.set(SQUARE.seals);
    if (import.meta.env.DEV) Object.assign(window, { __nervixSquare: { device, detail } });
    return () => landmarkFootprints.set(NO_FOOTPRINTS);
  }, [device, detail]);
  return (
    <>
      <Light />
      <Backdrop later={drawn ? later.current : null} centre={SQUARE.fountain} />
      <group name={ARRIVAL_ROOT} position={[...AT]}>
        <Heart url={arrivalUrl(base, plaza)} detail={detail} pictures={pictures} onMirror={setMirror} />
        <SquareSection section="ground" detail={detail} pictures={pictures} mirror={mirror} />
        {drawn && LATER.map((section) => (
          <Suspense key={section} fallback={null}>
            <SquareSection section={section} detail={later.current ?? detail} pictures={pictures} mirror={mirror} />
          </Suspense>
        ))}
      </group>
      {drawn && !NEW_CASINO && <Suspense fallback={null}><Casino detail={later.current ?? detail} /></Suspense>}
      {drawn && <PinnedCamera />}
      <Pedestrians plaza={plaza} plans={WALKERS} />
      <TownGuide plaza={plaza} standing={GUIDE} />
    </>
  );
}
