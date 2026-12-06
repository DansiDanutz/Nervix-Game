/**
 * The market-room contract (../market-room.json): the limits the server enforces on GET /market,
 * the disclaimer, and where the Market Corner stands on the arrival street.
 *
 * The corner is checked against the district spec and the exported square's layout
 * (app/public/slice/manifest.json, the obstacles the player and the walkers collide with), the way
 * the client's spot tests are. The first untouched frame (AGENTS.md) is checked by the method of
 * app/src/scene/townGuideSpot.test.ts: the arrival camera behind the spawn, at the full boom and
 * pulled all the way in, must not see any part of the corner at any screen shape.
 *
 * The camera rig, the town guide's spot, the walkers' paths, the guide's and walkers' talk radii,
 * the landmark reach and the scaffold sizes below are mirrors of client values (named at each). The
 * client lane's app/src/world/marketCornerSpot.test.ts checks this contract against the real ones,
 * so a mirror that drifts fails there. CI's world job runs this folder's tests.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { loadRegistry } from "./district-registry.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const contract = readJson(join(HERE, "..", "market-room.json"));
const spec = readJson(join(HERE, `${contract.district}.json`));
const manifest = readJson(join(HERE, "..", "..", "..", "app", "public", "slice", "manifest.json"));
const layout = manifest.runtime_layout;
const plaza = layout.plaza;
const { screen, seats } = contract.corner;

/** app/src/player/cameraRig.ts VIEW.exterior, and the canvas's vertical field of view (SceneView.tsx). */
const EXTERIOR = Object.freeze({ distance: 3.0, pitch: 0.12, eye: 1.62, shoulder: 1.3, lookAhead: 6, lookDrop: 0.1 });
const FOV_DEG = 55;
/** The judged first frame (first-frame-quality.spec.ts), a phone held upright, and an ultrawide monitor. */
const ASPECTS = [1672 / 941, 390 / 844, 32 / 9];
/** app/src/scene/plazaWalkers.ts TOWN_GUIDE.path[0], and the walkers' paths (PLAZA_WALKERS) as polylines. */
const TOWN_GUIDE = Object.freeze({ x: 26, z: 1.8 });
const arc = (cx, cz, r, from, to, n) => Array.from({ length: n + 1 }, (_, i) => {
  const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cz + r * Math.sin(a)];
});
const WALKER_PATHS = Object.freeze({
  fountain_arc: arc(0, 0, 6.6, -60, 60, 12),
  street_north: [[8.5, 1.8], [16.5, 1.8]],
  street_south: [[16.5, -1.8], [8.5, -1.8]],
  talk_a: [[6.4, -4.1]],
  talk_b: [[7.1, -3.55]],
});
/** app/src/world/townGuide.ts GUIDE_EXIT_M: the guide talks until the player is this far away. */
const GUIDE_EXIT_M = 4.2;
/** app/src/world/townsfolkLines.ts REARM_DISTANCE_M: a walker's bubble closes only beyond this. */
const WALKER_VOICE_M = 6;
/** app/src/player/PlayerController.tsx INTERACT_DISTANCE: the landmark prompt's (and plaque's) reach. */
const LANDMARK_REACH_M = 2.6;
/** app/src/world/targets.ts PLAZA_DOOR_REACH: a merchant door is on offer this close. */
const DOOR_REACH_M = 2.8;
/** The player's collision radius (PlayerController.tsx PLAYER_RADIUS) and the walkers' margin (WALKER_MARGIN). */
const PLAYER_RADIUS_M = 0.35;
/** app/src/world/constructionSites.ts SCAFFOLD: the frame and "Coming soon" sign in front of a held plot. */
const SCAFFOLD = Object.freeze({ width: 6.4, offset: 0.9, depth: 0.9, signWidth: 2.2, signOut: 2.6 });
/**
 * The measured footprints of the landmarks anchored to objects in the arrival GLB, as the client's
 * tests hold them (app/src/world/landmarks.test.ts OBJECTS). The other landmarks (the Compass Rose,
 * the fountain and the merchant house) are placed from the manifest.
 */
const GLB_LANDMARKS = Object.freeze({
  cafe: { minX: -8, maxX: 2.8, minZ: 5.7, maxZ: 9.8 },
  casino: { minX: -6.7, maxX: -1.4, minZ: -7.3, maxZ: -4.6 },
  arcade: { minX: -41.5, maxX: -8.9, minZ: 8.1, maxZ: 8.9 },
  "street-arch": { minX: -45, maxX: -43, minZ: -8.3, maxZ: 8.8 },
});

/** A seated figure: a body's width around the seat, up to the top of a standing head (generous). */
const BODY_RADIUS_M = 0.6;
const FIGURE_TOP_M = 2;
/** Clear paving kept around the screen's footprint and between a seated player and any collider. */
const SCREEN_CLEARANCE_M = 0.3;

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const seatSpot = (s) => ({ x: s.position[0], z: s.position[1] });
const anchor = { x: screen.anchor[0], z: screen.anchor[2] };
/** Ground distance from a point to a box (0 inside it). */
const toBox = (b, p) => Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minZ - p.z, 0, p.z - b.maxZ));
/** The screen's ground footprint: its width along the face, a hand's depth through it. */
function screenFootprint() {
  const [ox, oz] = screen.outward;
  const along = { x: oz, z: -ox };
  const ends = [-1, 1].map((s) => ({ x: anchor.x + (along.x * s * screen.width) / 2, z: anchor.z + (along.z * s * screen.width) / 2 }));
  const pad = 0.1;
  return {
    minX: Math.min(...ends.map((e) => e.x)) - pad, maxX: Math.max(...ends.map((e) => e.x)) + pad,
    minZ: Math.min(...ends.map((e) => e.z)) - pad, maxZ: Math.max(...ends.map((e) => e.z)) + pad,
  };
}
const boxGap = (a, b) => Math.hypot(Math.max(a.minX - b.maxX, 0, b.minX - a.maxX), Math.max(a.minZ - b.maxZ, 0, b.minZ - a.maxZ));
const insideBounds = (b, p, margin) => p.x >= b.minX + margin && p.x <= b.maxX - margin && p.z >= b.minZ + margin && p.z <= b.maxZ - margin;

// The arrival camera (cameraRig.ts thirdPersonFrame / frameAtBoom), mirrored.
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (a) => {
  const length = Math.hypot(a.x, a.y, a.z);
  return { x: a.x / length, y: a.y / length, z: a.z / length };
};
function thirdPersonFrame(at, yaw, view) {
  const flat = Math.cos(view.pitch) * view.distance;
  const offset = { x: Math.sin(yaw) * flat, y: Math.sin(view.pitch) * view.distance, z: Math.cos(yaw) * flat };
  // Screen-right (cameraRig.ts moveVector(0, 1, yaw)): forward (-sin, -cos) turned -90 degrees.
  const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  return {
    camera: { x: at.x + offset.x + right.x * view.shoulder, y: view.eye + offset.y, z: at.z + offset.z + right.z * view.shoulder },
    target: { x: at.x - Math.sin(yaw) * view.lookAhead + right.x * view.shoulder, y: view.eye - view.lookDrop, z: at.z - Math.cos(yaw) * view.lookAhead + right.z * view.shoulder },
  };
}
function arrivalCameras() {
  const spawn = plaza.spawn;
  const full = thirdPersonFrame(spawn, spawn.yaw, EXTERIOR);
  // Pulled all the way in: the camera on the boom's pivot, the player's eye.
  const pulled = { camera: { x: spawn.x, y: EXTERIOR.eye, z: spawn.z }, target: full.target };
  return [full, pulled];
}
function inCamera(camera, target, point) {
  const forward = unit(sub(target, camera));
  const right = unit(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  const rel = sub(point, camera);
  return { ahead: dot(rel, forward), right: dot(rel, right), up: dot(rel, up) };
}
function sees(camera, target, point, aspect) {
  const p = inCamera(camera, target, point);
  if (p.ahead <= 0) return false;
  const halfHeight = Math.tan((FOV_DEG * Math.PI) / 360) * p.ahead;
  return Math.abs(p.up) <= halfHeight && Math.abs(p.right) <= halfHeight * aspect;
}
/** Every part of the corner as points: the screen's face on a grid, and a seated figure at each seat. */
function cornerPoints() {
  const [ox, oz] = screen.outward;
  const along = { x: oz, z: -ox };
  const face = [];
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) {
      const s = (i / 4 - 0.5) * screen.width;
      face.push({ x: anchor.x + along.x * s, y: screen.anchor[1] + (j / 4 - 0.5) * screen.height, z: anchor.z + along.z * s });
    }
  }
  const posts = face.map((p) => ({ ...p, y: 0 }));
  const figures = seats.flatMap((seat) => {
    const { x, z } = seatSpot(seat);
    const around = [[0, 0], ...Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * BODY_RADIUS_M, Math.sin((i * Math.PI) / 4) * BODY_RADIUS_M])];
    return around.flatMap(([dx, dz]) => [0, 1, 2, 3, 4].map((k) => ({ x: x + dx, y: (FIGURE_TOP_M * k) / 4, z: z + dz })));
  });
  return [...face, ...posts, ...figures];
}
function pathSamples(path) {
  if (path.length === 1) return [{ x: path[0][0], z: path[0][1] }];
  return path.slice(1).flatMap(([bx, bz], i) => {
    const [ax, az] = path[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
    return Array.from({ length: steps + 1 }, (_, k) => ({ x: ax + ((bx - ax) * k) / steps, z: az + ((bz - az) * k) / steps }));
  });
}
/** The scaffold frame and its sign in front of a plot door (constructionSites.ts scaffoldLayout), as ground boxes. */
function scaffoldBoxes(door, outward) {
  const [ox, oz] = outward;
  const along = { x: oz, z: -ox };
  const box = (out0, out1, half) => {
    const corners = [out0, out1].flatMap((o) => [-half, half].map((s) => ({ x: door.x + ox * o + along.x * s, z: door.z + oz * o + along.z * s })));
    return { minX: Math.min(...corners.map((c) => c.x)), maxX: Math.max(...corners.map((c) => c.x)), minZ: Math.min(...corners.map((c) => c.z)), maxZ: Math.max(...corners.map((c) => c.z)) };
  };
  return [box(SCAFFOLD.offset, SCAFFOLD.offset + SCAFFOLD.depth, SCAFFOLD.width / 2), box(SCAFFOLD.signOut - 0.1, SCAFFOLD.signOut + 0.1, SCAFFOLD.signWidth / 2)];
}
/** True when the straight line from a to b crosses the box (sampled every 5 cm). */
function lineCrosses(a, b, box) {
  const steps = Math.ceil(distance(a, b) / 0.05);
  for (let i = 0; i <= steps; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / steps, z: a.z + ((b.z - a.z) * i) / steps };
    if (toBox(box, p) === 0) return true;
  }
  return false;
}

test("market-room is a frozen, versioned contract with a note", () => {
  assert.equal(contract.contract, "market-room");
  assert.equal(contract.version, 1);
  assert.equal(contract.frozen, true);
  assert.ok(typeof contract.note === "string" && contract.note.length > 0);
  assert.deepEqual(Object.keys(contract), [
    "contract", "version", "frozen", "note", "district", "route", "source", "refresh_hours", "tips_schedule_hours", "limits", "disclaimer", "corner",
  ]);
  assert.equal(contract.route, "/market");
  assert.equal(contract.source, "SemeOS Trading Commander");
});

test("the corner belongs to a registered district, by its canonical id", () => {
  const registry = loadRegistry(HERE);
  assert.deepEqual(registry.errors, []);
  assert.ok(registry.ids.includes(contract.district), contract.district);
  assert.equal(manifest.district, contract.district, "the slice layout is the corner's district");
});

test("version 1 holds the brief's refresh hours, text and list limits", () => {
  assert.equal(contract.refresh_hours, 4);
  assert.equal(contract.tips_schedule_hours, 12);
  assert.deepEqual(contract.limits.text, {
    headline: 160, summary: 600, zmarty: 600, thesis: 600, invalidation: 600, risks: 600, reason: 200, watch: 200, symbol: 12,
    regime: 40, timeframe: 20, source: 80, fear_greed_label: 40, outcome_status: 40,
  });
  assert.deepEqual(contract.limits.lists, { setups: 6, avoid: 6, watch: 6, sources: 8, earlier: 3 });
  for (const n of [...Object.values(contract.limits.text), ...Object.values(contract.limits.lists)]) assert.ok(Number.isInteger(n) && n > 0);
  assert.deepEqual(contract.limits.directions, ["LONG", "SHORT", "WAIT"]);
  assert.deepEqual(contract.limits.coins, ["BTC", "ETH", "SOL"]);
  assert.deepEqual(contract.limits.score_range, [0, 100]);
});

test("the symbol pattern is upper-case letters and digits, as long as the symbol limit", () => {
  const symbol = new RegExp(contract.limits.symbol_pattern, "u");
  for (const ok of ["BTC", "SOL", "1000PEPE", "A".repeat(contract.limits.text.symbol)]) assert.match(ok, symbol);
  for (const bad of ["", "btc", "BTC-USD", "BTC ", "<b>", "A".repeat(contract.limits.text.symbol + 1), "ÉTH"]) assert.doesNotMatch(bad, symbol);
  for (const coin of contract.limits.coins) assert.match(coin, symbol);
});

test("the disclaimer is the brief's text: plain, and it says this is not financial advice", () => {
  assert.equal(
    contract.disclaimer,
    "Free market notes for learning, written by SemeOS. Not financial advice: trading with leverage can lose more than you put in. Do your own research.",
  );
  assert.match(contract.disclaimer, /Not financial advice/);
  assert.doesNotMatch(contract.disclaimer, /[<>{}]/);
});

test("the screen is a sized, upright face with a unit outward normal whose yaw follows the district convention", () => {
  assert.deepEqual(Object.keys(contract.corner), ["screen", "seats", "seat_reach_m", "screen_reach_m"]);
  assert.deepEqual(Object.keys(screen), ["anchor", "outward", "yaw", "width", "height"]);
  assert.equal(screen.anchor.length, 3);
  assert.ok(screen.anchor.every(Number.isFinite));
  const [ox, oz] = screen.outward;
  assert.ok(Math.abs(Math.hypot(ox, oz) - 1) < 1e-6, "outward is a unit vector");
  assert.ok(Math.abs(screen.yaw - Math.atan2(ox, oz)) < 1e-6, "yaw = atan2(outward_x, outward_z)");
  assert.ok(screen.width >= 2 && screen.width <= 4, `a big screen, ${screen.width} m wide`);
  assert.ok(screen.height >= 1 && screen.height <= screen.width, `${screen.height} m tall`);
  const bottom = screen.anchor[1] - screen.height / 2;
  assert.ok(bottom >= 1, `the bottom edge (${bottom} m) clears a walker's head on the paving below it`);
});

test("the screen stands inside the plaza bounds, on open paving clear of every collider", () => {
  const foot = screenFootprint();
  for (const b of [spec.bounds.runtime, plaza.bounds]) {
    for (const corner of [{ x: foot.minX, z: foot.minZ }, { x: foot.maxX, z: foot.maxZ }]) assert.ok(insideBounds(b, corner, 0.2), `(${corner.x}, ${corner.z})`);
  }
  for (const b of plaza.obstacles) {
    assert.ok(boxGap(foot, b) >= SCREEN_CLEARANCE_M, `${boxGap(foot, b).toFixed(2)} m from the box at (${b.minX}, ${b.minZ})`);
  }
});

test("three to five seats, each an id, a ground position and a look yaw", () => {
  assert.ok(seats.length >= 3 && seats.length <= 5, `${seats.length} seats`);
  const ids = seats.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const seat of seats) {
    assert.deepEqual(Object.keys(seat), ["id", "position", "yaw"], JSON.stringify(seat));
    assert.match(seat.id, /^market-seat-[1-9]$/);
    assert.equal(seat.position.length, 2);
    assert.ok([...seat.position, seat.yaw].every(Number.isFinite));
  }
});

test("every seat faces the screen from in front of it, four to seven metres away", () => {
  const [ox, oz] = screen.outward;
  for (const seat of seats) {
    const s = seatSpot(seat);
    const d = distance(s, anchor);
    assert.ok(d >= 4 && d <= 7, `${seat.id} is ${d.toFixed(2)} m from the screen`);
    // In front of the face, and not so far to the side that the screen is seen edge-on.
    const toSeat = { x: (s.x - anchor.x) / d, z: (s.z - anchor.z) / d };
    const offAxis = (Math.acos(toSeat.x * ox + toSeat.z * oz) * 180) / Math.PI;
    assert.ok(offAxis <= 40, `${seat.id} sees the face ${offAxis.toFixed(1)} degrees off its axis`);
    // The sitter's forward (-sin yaw, -cos yaw) points at the screen's anchor.
    const forward = { x: -Math.sin(seat.yaw), z: -Math.cos(seat.yaw) };
    const toScreen = { x: (anchor.x - s.x) / d, z: (anchor.z - s.z) / d };
    const error = (Math.acos(Math.min(1, forward.x * toScreen.x + forward.z * toScreen.z)) * 180) / Math.PI;
    assert.ok(error < 0.5, `${seat.id} looks ${error.toFixed(2)} degrees away from the screen`);
  }
});

test("every seat is inside the plaza bounds and clear of every collider, with nothing tall between it and the screen", () => {
  for (const seat of seats) {
    const s = seatSpot(seat);
    for (const b of [spec.bounds.runtime, plaza.bounds]) assert.ok(insideBounds(b, s, PLAYER_RADIUS_M + 0.2), `${seat.id} inside the bounds`);
    for (const b of plaza.obstacles) {
      assert.ok(toBox(b, s) > PLAYER_RADIUS_M + SCREEN_CLEARANCE_M, `${seat.id} is ${toBox(b, s).toFixed(2)} m from the box at (${b.minX}, ${b.minZ})`);
      // A seated eye is about a metre up: a box taller than that between the seat and the screen hides it.
      if ((b.top_y ?? Infinity) > 1) assert.equal(lineCrosses(s, anchor, b), false, `${seat.id}'s view is blocked by the box at (${b.minX}, ${b.minZ})`);
    }
    assert.ok(toBox(screenFootprint(), s) > PLAYER_RADIUS_M + SCREEN_CLEARANCE_M, `${seat.id} clear of the screen`);
  }
});

test("seats are far enough apart for two sitters, and the reaches are sane", () => {
  for (let i = 0; i < seats.length; i++) {
    for (let j = i + 1; j < seats.length; j++) {
      const d = distance(seatSpot(seats[i]), seatSpot(seats[j]));
      assert.ok(d >= 2 * PLAYER_RADIUS_M + 0.2, `${seats[i].id} and ${seats[j].id} are ${d.toFixed(2)} m apart`);
    }
  }
  assert.ok(contract.corner.seat_reach_m > 0 && contract.corner.seat_reach_m <= 1.5);
  // A click on the screen works from every seat, and not from across the square.
  const farthest = Math.max(...seats.map((s) => distance(seatSpot(s), anchor)));
  assert.ok(contract.corner.screen_reach_m > farthest, `screen reach ${contract.corner.screen_reach_m} m covers the seats (${farthest.toFixed(2)} m)`);
  assert.ok(contract.corner.screen_reach_m <= 10);
  assert.ok(distance(plaza.spawn, anchor) > contract.corner.screen_reach_m, "not from the spawn");
});

test("the frustum check itself: the fountain is in the arrival view, a point behind the camera is not", () => {
  const [{ camera, target }] = arrivalCameras();
  const fountain = { x: plaza.fountain.x, y: 1.5, z: plaza.fountain.z };
  for (const aspect of ASPECTS) assert.equal(sees(camera, target, fountain, aspect), true, `aspect ${aspect.toFixed(2)}`);
  assert.equal(sees(camera, target, { x: camera.x + 5, y: 1.5, z: camera.z }, ASPECTS[0]), false);
  assert.ok(camera.x > plaza.spawn.x, "the camera is behind the spawn, looking west");
  // The mirror agrees with the spec's spawn and the spawn camera the client's tests use (nearFade.test.ts: 21.98, -0.70).
  assert.ok(Math.abs(camera.x - 21.98) < 0.01 && Math.abs(camera.z + 0.7) < 0.01, `camera at (${camera.x.toFixed(2)}, ${camera.z.toFixed(2)})`);
  assert.deepEqual(spec.spawn.runtime.filter((_, i) => i !== 1), [plaza.spawn.x, plaza.spawn.z]);
});

test("no part of the corner is in the arrival view, at any screen shape: all of it is behind the camera", () => {
  for (const { camera, target } of arrivalCameras()) {
    for (const point of cornerPoints()) {
      for (const aspect of ASPECTS) assert.equal(sees(camera, target, point, aspect), false, `(${point.x.toFixed(2)}, ${point.y}, ${point.z.toFixed(2)}) at aspect ${aspect.toFixed(2)}`);
      assert.ok(inCamera(camera, target, point).ahead < -1, `behind the camera by a clear metre: ${inCamera(camera, target, point).ahead.toFixed(2)} m ahead`);
    }
  }
});

test("the corner keeps clear of the town guide: no seat is in the guide's talk radius and the guide hides no screen", () => {
  for (const seat of seats) {
    const d = distance(seatSpot(seat), TOWN_GUIDE);
    assert.ok(d > GUIDE_EXIT_M + 0.2, `${seat.id} is ${d.toFixed(2)} m from the guide`);
    assert.ok(toBox({ minX: TOWN_GUIDE.x - BODY_RADIUS_M, maxX: TOWN_GUIDE.x + BODY_RADIUS_M, minZ: TOWN_GUIDE.z - BODY_RADIUS_M, maxZ: TOWN_GUIDE.z + BODY_RADIUS_M }, seatSpot(seat)) > 0);
    const guideBody = { minX: TOWN_GUIDE.x - BODY_RADIUS_M, maxX: TOWN_GUIDE.x + BODY_RADIUS_M, minZ: TOWN_GUIDE.z - BODY_RADIUS_M, maxZ: TOWN_GUIDE.z + BODY_RADIUS_M };
    assert.equal(lineCrosses(seatSpot(seat), anchor, guideBody), false, `the guide stands between ${seat.id} and the screen`);
  }
  assert.ok(toBox(screenFootprint(), TOWN_GUIDE) > GUIDE_EXIT_M, "the screen is not at the guide's elbow");
});

test("the corner is on no walker's path and out of every walker's voice", () => {
  const spots = [...seats.map(seatSpot), anchor];
  for (const [id, path] of Object.entries(WALKER_PATHS)) {
    for (const p of pathSamples(path)) {
      for (const spot of spots) assert.ok(distance(p, spot) > WALKER_VOICE_M, `${id} passes ${distance(p, spot).toFixed(2)} m from (${spot.x}, ${spot.z})`);
    }
  }
});

test("no landmark plaque is in reach from the corner, and no door either", () => {
  const reach = contract.corner.seat_reach_m;
  const spots = [...seats.map(seatSpot), anchor];
  const plaques = [
    ["compass-rose", { minX: plaza.spawn.x, maxX: plaza.spawn.x, minZ: plaza.spawn.z, maxZ: plaza.spawn.z }],
    ["fountain", { minX: -plaza.fountain.radius, maxX: plaza.fountain.radius, minZ: -plaza.fountain.radius, maxZ: plaza.fountain.radius }],
    ["merchant-house", { minX: plaza.test_builder_door.x, maxX: plaza.test_builder_door.x, minZ: plaza.test_builder_door.z, maxZ: plaza.test_builder_door.z }],
    ...Object.entries(GLB_LANDMARKS),
  ];
  for (const [id, footprint] of plaques) {
    for (const spot of spots) assert.ok(toBox(footprint, spot) > LANDMARK_REACH_M + reach, `${id} is ${toBox(footprint, spot).toFixed(2)} m from (${spot.x}, ${spot.z})`);
  }
  const doors = [
    ["casino", layout.facade_door],
    ["merchant house", plaza.test_builder_door],
    ...layout.plots.map((p) => [p.id, { x: p.door[0], z: p.door[2] }]),
    ...spec.venues.map((v) => [v.id, { x: v.threshold_runtime[0], z: v.threshold_runtime[2] }]),
  ];
  assert.ok(doors.length > 3);
  for (const [id, door] of doors) {
    for (const spot of spots) assert.ok(distance(door, spot) > DOOR_REACH_M + reach, `${id} door is ${distance(door, spot).toFixed(2)} m from (${spot.x}, ${spot.z})`);
  }
});

test("a held plot's scaffold and sign never stand on a seat or in front of the screen", () => {
  assert.equal(spec.plots.length, layout.plots.length);
  for (const plot of spec.plots) {
    const door = { x: plot.door_runtime[0], z: plot.door_runtime[2] };
    for (const box of scaffoldBoxes(door, plot.outward_runtime)) {
      for (const seat of seats) assert.ok(toBox(box, seatSpot(seat)) > PLAYER_RADIUS_M + SCREEN_CLEARANCE_M, `${plot.id}'s scaffold at ${seat.id}`);
      assert.ok(boxGap(box, screenFootprint()) > SCREEN_CLEARANCE_M, `${plot.id}'s scaffold at the screen`);
      for (const seat of seats) assert.equal(lineCrosses(seatSpot(seat), anchor, box), false, `${plot.id}'s scaffold hides the screen from ${seat.id}`);
    }
  }
});
