/**
 * Golden-hour sky dome as a shader that reproduces Blender's ArrivalWorld (skyRamp.ts): the
 * six-stop colour ramp over the view height, cream cloud banks from a 3D noise mask (scale 3,
 * linear ramp 0.55 -> 0.75), times the camera strength. Colours are linear-light uniforms
 * (THREE.Color converts the sRGB hex), and the result goes through the same tone mapping and
 * output colour space as the buildings, as Blender's camera sees its world through the AgX view.
 * Never fogged. Blender's sun lamp is invisible to the camera, so there is no sun disc.
 */
import * as THREE from "three";
import { BLENDER_WORLD, SKY_STOP_COUNT } from "./skyRamp";

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uStops[SKY_STOPS];
uniform float uPos[SKY_STOPS];
uniform float uStrength;
uniform vec3 uCloud;
uniform vec3 uCloudShade;
uniform vec3 uCloudHighlight;
uniform vec3 uHorizonGlow;
uniform float uCloudScale;
uniform float uCloudLow;
uniform float uCloudHigh;
uniform float uTime;
varying vec3 vDir;

float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(hash3(i), hash3(i + vec3(1.0, 0.0, 0.0)), f.x);
  float b = mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x);
  float c = mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x);
  float d = mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x);
  return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
}
// 3-octave value FBM + 1 sun-offset sample = 4 noise calls total (same GPU budget as original
// 4-octave sky dome, keeping WebGL High locked at 60fps during street-walk).
float fbm3(vec3 p) {
  float s = 0.5 * noise3(p);
  s += 0.25 * noise3(p * 2.04 + vec3(1.7, -0.9, 0.4));
  s += 0.125 * noise3(p * 4.12 + vec3(-2.3, 1.5, -0.8));
  return s / 0.875;
}

float sstep(float lo, float hi, float x) {
  float t = clamp((x - lo) / max(hi - lo, 1e-5), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

vec3 ramp(float fac) {
  vec3 col = uStops[0];
  for (int i = 0; i < SKY_STOPS - 1; i++) {
    float t = clamp((fac - uPos[i]) / max(uPos[i + 1] - uPos[i], 1e-5), 0.0, 1.0);
    col = mix(col, uStops[i + 1], t);
  }
  return col;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 col = ramp(d.y);
  // Crisp Mediterranean golden-hour blue overhead and subtle warm peach horizon glow.
  float hBand = 1.0 - clamp(d.y * 4.5, 0.0, 1.0);
  col = mix(col, uHorizonGlow, hBand * hBand * 0.24);
  col = mix(col, vec3(0.22, 0.46, 0.84), sstep(0.16, 0.62, d.y) * 0.20);

  // Perspective-projected cumulus sky plane: distinct sculpted puffs foreshortening toward the horizon.
  float elev = max(d.y, 0.04);
  float proj = 1.0 / (elev + 0.26);
  vec3 drift = vec3(uTime * 0.0022, uTime * 0.0007, 0.0);
  vec3 p = vec3(d.x * proj * 1.05, -d.z * proj * 1.05, d.y * 1.1) * (uCloudScale * 0.38)
         + vec3(1.35, 0.85, 0.25) + drift;
  float baseN = fbm3(p);

  float elevMask = sstep(0.06, 0.14, d.y) * (1.0 - 0.30 * sstep(0.48, 0.90, d.y));
  float cloud = sstep(uCloudLow - 0.04, uCloudHigh - 0.11, baseN) * elevMask;

  // Directional golden-hour shading: luminous warm cream tops over soft rose-lavender undersides.
  float litN = noise3(p + vec3(0.22, -0.10, 0.24));
  float sunLit = clamp((baseN - litN) * 2.2 + 0.56 + d.y * 0.24, 0.0, 1.0);
  vec3 cloudCol = mix(uCloudShade, uCloud, sunLit);
  cloudCol = mix(cloudCol, uCloudHighlight, sstep(0.46, 0.88, sunLit) * 0.88);

  col = mix(col, cloudCol, cloud * 0.94) * uStrength;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function skyMaterial(time: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "arrival_sky",
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    defines: { SKY_STOPS: SKY_STOP_COUNT },
    uniforms: {
      uStops: { value: BLENDER_WORLD.stops.map((s) => new THREE.Color(s.color)) },
      uPos: { value: BLENDER_WORLD.stops.map((s) => s.position) },
      uStrength: { value: BLENDER_WORLD.strength },
      uCloud: { value: new THREE.Color(BLENDER_WORLD.cloudColor) },
      uCloudShade: { value: new THREE.Color("#d4a6c2") },
      uCloudHighlight: { value: new THREE.Color("#fff7eb") },
      uHorizonGlow: { value: new THREE.Color("#ffddb0") },
      uCloudScale: { value: BLENDER_WORLD.cloudScale },
      uCloudLow: { value: BLENDER_WORLD.cloudLow },
      uCloudHigh: { value: BLENDER_WORLD.cloudHigh },
      uTime: time,
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}
