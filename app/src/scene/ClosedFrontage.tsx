/**
 * Shut gates on openings that are not doors: street doors with no merchant,
 * the cafe's three arches, and the arcade bays that have no plot.
 */
import { CLOSED_OPENINGS, type ClosedOpening } from "./closedOpenings";

const WOOD = "#4a2c1c";
const IRON = "#8d7344";

function Gate({ opening }: { opening: ClosedOpening }) {
  const bars = [];
  const n = Math.max(3, Math.round(opening.width / 0.28));
  for (let i = 0; i < n; i += 1) bars.push(-opening.width / 2 + (opening.width * (i + 0.5)) / n);
  return (
    <group name={`closed_${opening.id}`} position={[opening.x, 0, opening.z]} rotation={[0, opening.yaw, 0]}>
      <mesh position={[0, 1.2, 0]} castShadow>
        <boxGeometry args={[opening.width, 2.35, 0.06]} />
        <meshStandardMaterial color={WOOD} roughness={0.72} />
      </mesh>
      {bars.map((x) => (
        <mesh key={x} position={[x, 1.2, 0.04]} castShadow>
          <boxGeometry args={[0.045, 2.15, 0.04]} />
          <meshStandardMaterial color={IRON} metalness={0.65} roughness={0.38} />
        </mesh>
      ))}
      <mesh position={[0, 2.42, 0]}>
        <boxGeometry args={[opening.width + 0.08, 0.08, 0.08]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.35} />
      </mesh>
    </group>
  );
}

/** Every decorative entrance on the square, drawn shut. */
export function ClosedFrontage() {
  return (
    <group name="closed_openings">
      {CLOSED_OPENINGS.map((opening) => (
        <Gate key={opening.id} opening={opening} />
      ))}
    </group>
  );
}
