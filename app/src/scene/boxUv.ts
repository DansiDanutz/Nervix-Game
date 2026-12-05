/**
 * World-space box-projected UVs (pure maths: no runtime imports, unit-tested with Node type stripping).
 *
 * A runtime port of the Blender kit's set_box_projection_uv (blender/scripts/openpoker_common.py): each
 * vertex takes the two world coordinates across its dominant normal axis, divided by the texture's
 * metres-per-repeat, so a tiled texture lines up across neighbouring objects. The kit applies it only
 * to objects it merges by material; objects it keeps whole (the velvet runners, swags and drapes)
 * reach the GLB with a textured material and no UVs at all, and every texel lookup then reads (0, 0).
 *
 * Frames: the runtime is y-up (Blender z), and runtime z is Blender -y. The glTF exporter writes
 * v as 1 - v, so the result matches what Blender would have exported.
 */

/** Column-major 4x4, as THREE.Matrix4.elements. */
export type Matrix4Elements = ArrayLike<number>;

/** Metres per repeat of the baked velvet weave (openpoker_kit._velvet: tex_scale 0.6). */
export const VELVET_METRES_PER_REPEAT = 0.6;

function transformPoint(m: Matrix4Elements, x: number, y: number, z: number): [number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function transformDirection(m: Matrix4Elements, x: number, y: number, z: number): [number, number, number] {
  return [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
}

/**
 * Two floats per vertex. `positions` and `normals` hold three floats per vertex in the mesh's own frame;
 * `matrix` takes them to the world (the scene root) frame.
 */
export function boxProjectUv(
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
  matrix: Matrix4Elements,
  metresPerRepeat: number,
): Float32Array {
  if (!(metresPerRepeat > 0)) throw new RangeError(`metresPerRepeat must be positive, got ${metresPerRepeat}`);
  if (positions.length !== normals.length || positions.length % 3 !== 0) {
    throw new RangeError(`positions (${positions.length}) and normals (${normals.length}) must match, three floats per vertex`);
  }
  const count = positions.length / 3;
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const [wx, wy, wz] = transformPoint(matrix, positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    const [nx, ny, nz] = transformDirection(matrix, normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
    // Blender (x, y, z) = runtime (x, -z, y).
    const bx = wx;
    const by = -wz;
    const bz = wy;
    const ax = Math.abs(nx);
    const ay = Math.abs(nz); // Blender y
    const az = Math.abs(ny); // Blender z
    const [u, v] = az >= ax && az >= ay ? [bx, by] : ay >= ax ? [bx, bz] : [by, bz];
    uv[i * 2] = u / metresPerRepeat;
    uv[i * 2 + 1] = 1 - v / metresPerRepeat;
  }
  return uv;
}
