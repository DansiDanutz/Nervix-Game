// The page around the game. The town, people, movement and shaders all come from nervix.wasm, written in Blood;
// this file only hands it time and input, and hands its numbers to the graphics chip. others.js talks to the server.
import { meetOthers } from "./others.js";
import { listen } from "./sound.js";
const $ = (id) => document.getElementById(id);
const canvas = $("view");
const asked = new URLSearchParams(location.search);
const gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "high-performance", alpha: false });
if (!gl) { $("load").textContent = "This browser can't show 3D graphics (WebGL 2)."; throw new Error("no webgl2"); }
gl.getExtension("EXT_color_buffer_float");
gl.getExtension("EXT_color_buffer_half_float");
gl.getExtension("OES_texture_float_linear");
const { instance } = await WebAssembly.instantiateStreaming(fetch("./nervix.wasm"), {});
const blood = instance.exports;
blood.__wasm_call_ctors?.();

const floats = (n) => { const at = blood.blood_alloc(n * 4, 16) >>> 0; return { at, n, get view() { return new Float32Array(blood.memory.buffer, at, n); } }; };
const text = (id) => {
  const at = blood.blood_alloc(65536, 16) >>> 0;
  const n = blood.nervix_text(id, at, 65536);
  const words = new TextDecoder().decode(new Uint8Array(blood.memory.buffer, at, n));
  blood.blood_free(at, 65536);
  return words;
};
const touch = matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 1;
const detail = Number(asked.get("detail") ?? (touch ? 0.6 : 1));

function program(vertex, fragment) {
  const p = gl.createProgram();
  for (const [kind, id] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const s = gl.createShader(kind);
    gl.shaderSource(s, text(id));
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`shader ${id}: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const at = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(p, i).name.replace("[0]", "");
    at[name] = gl.getUniformLocation(p, name);
  }
  return { p, at };
}

function shape(part, fine) {
  const size = blood.nervix_build(part, fine, 16, 0, 16, 0);
  const corners = Number(size >> 32n), tris = Number(size & 0xffffffffn);
  const a = blood.blood_alloc(corners * 48, 16) >>> 0, b = blood.blood_alloc(tris * 4, 16) >>> 0;
  blood.nervix_build(part, fine, a, corners * 12, b, tris);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(blood.memory.buffer, a, corners * 48), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(blood.memory.buffer, b, tris * 4), gl.STATIC_DRAW);
  for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 48, i * 12); }
  gl.bindVertexArray(null);
  blood.blood_free(a, corners * 48);
  blood.blood_free(b, tris * 4);
  return { vao, tris, corners };
}

const began = performance.now();
const solid = program(0, 1), dark = program(0, 2), skyProgram = program(3, 4), glow = program(3, 5), last = program(3, 6), contact = program(3, 7);
await new Promise((r) => setTimeout(r));
const town = shape(0, detail);
const rooms = [];
const looks = Array.from({ length: blood.nervix_looks() }, (_, i) => shape(i + 1, touch ? 0.72 : 1));
const nothing = gl.createVertexArray();

// The painted house names.
const board = Object.assign(document.createElement("canvas"), { width: 1024, height: 1024 });
const pen = board.getContext("2d");
pen.fillStyle = "#fff"; pen.textAlign = "center"; pen.textBaseline = "middle";
for (let i = 0; i < 8; i++) {
  let size = 84;
  do { pen.font = `600 ${size}px Georgia, "Times New Roman", serif`; size -= 2; } while (pen.measureText(text(10 + i)).width > 930);
  pen.fillText(text(10 + i), 512, i * 128 + 66);
}
const signs = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, signs);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, board);
gl.generateMipmap(gl.TEXTURE_2D);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

function target(w, h, colour, depth, compare) {
  const fbo = gl.createFramebuffer(), out = { fbo, w, h };
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  const add = (at, inner, format, type, filter) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, format, type, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, t, 0);
    return t;
  };
  if (colour) out.colour = add(gl.COLOR_ATTACHMENT0, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
  if (depth) out.depth = add(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, compare ? gl.LINEAR : gl.NEAREST);
  if (compare) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  if (!ok) throw new Error("this graphics chip can't hold the picture");
  return out;
}
const drop = (t) => { gl.deleteFramebuffer(t.fbo); for (const x of [t.colour, t.depth]) if (x) gl.deleteTexture(x); };
const townShade = target(touch ? 2048 : 4096, touch ? 2048 : 4096, false, true, true);
const folkShade = target(2048, 2048, false, true, true);
let scene, glowA, glowB, corners, sharp = Number(asked.get("sharp") ?? 0) || Math.min(devicePixelRatio, touch ? 1.75 : 2);
function resize() {
  const w = Math.max(1, Math.round(innerWidth * sharp)), h = Math.max(1, Math.round(innerHeight * sharp));
  if (scene?.w === w && scene.h === h) return;
  for (const t of [scene, glowA, glowB, corners]) if (t) drop(t);
  canvas.width = w; canvas.height = h;
  scene = target(w, h, true, true, false);
  corners = target(w >> 1 || 1, h >> 1 || 1, true, false, false);
  glowA = target(w >> 2 || 1, h >> 2 || 1, true, false, false);
  glowB = target(w >> 2 || 1, h >> 2 || 1, true, false, false);
}

const state = floats(blood.nervix_state_len()), frame = floats(blood.nervix_frame_len()), input = floats(8);
blood.nervix_start(state.at, state.n);
const people = blood.nervix_people(), sun = [0, 1, 2].map((i) => blood.nervix_sun(i));

// Keys, mouse, touch and the on-screen stick, all as the same few numbers.
const keys = new Set(), stick = { x: 0, y: 0, id: null };
let using = false, turn = 0, tilt = 0, zoom = 0, waving = false, moved = false;
const typing = (e) => e.target instanceof HTMLInputElement || $("sign").open;
addEventListener("keydown", (e) => { if (typing(e)) return; keys.add(e.code); if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault(); });
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => { keys.clear(); waving = false; });
const drags = new Map();
canvas.addEventListener("pointerdown", (e) => { drags.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); canvas.focus(); });
canvas.addEventListener("pointermove", (e) => {
  const was = drags.get(e.pointerId);
  if (!was) return;
  const spread = () => { const [a, b] = [...drags.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  if (drags.size === 2) { const before = spread(); drags.set(e.pointerId, [e.clientX, e.clientY]); zoom += (before - spread()) * 0.02; return; }
  turn -= (e.clientX - was[0]) * 0.0052; tilt += (e.clientY - was[1]) * 0.0036;
  drags.set(e.pointerId, [e.clientX, e.clientY]);
});
for (const k of ["pointerup", "pointercancel"]) canvas.addEventListener(k, (e) => drags.delete(e.pointerId));
canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoom += e.deltaY * 0.004; }, { passive: false });
const pad = $("stick"), knob = $("knob");
const push = (e) => {
  const r = pad.getBoundingClientRect(); let x = (e.clientX - r.left) / r.width * 2 - 1, y = 1 - (e.clientY - r.top) / r.height * 2;
  const n = Math.max(1, Math.hypot(x, y)); stick.x = x / n; stick.y = y / n;
  knob.style.transform = `translate(${stick.x * 36}px,${-stick.y * 36}px)`;
};
pad.addEventListener("pointerdown", (e) => { stick.id = e.pointerId; pad.setPointerCapture(e.pointerId); push(e); });
pad.addEventListener("pointermove", (e) => { if (e.pointerId === stick.id) push(e); });
for (const k of ["pointerup", "pointercancel"]) pad.addEventListener(k, () => { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ""; });
$("wave").addEventListener("pointerdown", () => { waving = true; });
for (const k of ["pointerup", "pointercancel", "pointerleave"]) $("wave").addEventListener(k, () => { waving = false; });
pad.hidden = $("wave").hidden = !touch;
$("hint").textContent = touch ? "Move with the stick. Drag to look around." : "Walk with W A S D or the arrows. Shift runs, F waves, drag to look around.";
if (touch) $("hint").style.bottom = "calc(170px + env(safe-area-inset-bottom))";

function invert(m) {
  const o = new Float32Array(16), a = m, b = [];
  const p = (i, j, k, l) => a[i] * a[j] - a[k] * a[l];
  b[0] = p(0, 5, 1, 4); b[1] = p(0, 6, 2, 4); b[2] = p(0, 7, 3, 4); b[3] = p(1, 6, 2, 5); b[4] = p(1, 7, 3, 5); b[5] = p(2, 7, 3, 6);
  b[6] = p(8, 13, 9, 12); b[7] = p(8, 14, 10, 12); b[8] = p(8, 15, 11, 12); b[9] = p(9, 14, 10, 13); b[10] = p(9, 15, 11, 13); b[11] = p(10, 15, 11, 14);
  const d = 1 / (b[0] * b[11] - b[1] * b[10] + b[2] * b[9] + b[3] * b[8] - b[4] * b[7] + b[5] * b[6]);
  o.set([a[5] * b[11] - a[6] * b[10] + a[7] * b[9], a[2] * b[10] - a[1] * b[11] - a[3] * b[9], a[13] * b[5] - a[14] * b[4] + a[15] * b[3], a[10] * b[4] - a[9] * b[5] - a[11] * b[3],
    a[6] * b[8] - a[4] * b[11] - a[7] * b[7], a[0] * b[11] - a[2] * b[8] + a[3] * b[7], a[14] * b[2] - a[12] * b[5] - a[15] * b[1], a[8] * b[5] - a[10] * b[2] + a[11] * b[1],
    a[4] * b[10] - a[5] * b[8] + a[7] * b[6], a[1] * b[8] - a[0] * b[10] - a[3] * b[6], a[12] * b[4] - a[13] * b[2] + a[15] * b[0], a[9] * b[2] - a[8] * b[4] - a[11] * b[0],
    a[5] * b[7] - a[4] * b[9] - a[6] * b[6], a[0] * b[9] - a[1] * b[7] + a[2] * b[6], a[13] * b[1] - a[12] * b[3] - a[14] * b[0], a[8] * b[3] - a[9] * b[1] + a[10] * b[0]]);
  return o.map((x) => x * d);
}
const bind = (slot, texture, at) => { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, texture); if (at) gl.uniform1i(at, slot); };

function drawTown(at) { gl.uniform1i(at.uBody, 0); const here = inside ? rooms[inside] : town; gl.bindVertexArray(here.vao); gl.drawElements(gl.TRIANGLES, here.tris, gl.UNSIGNED_INT, 0); }
function drawFolk(at, f) {
  gl.uniform1i(at.uBody, 1);
  for (let i = 0; i < people; i++) {
    if (f[47 + i * 180] < -30) continue; // nobody there
    const body = looks[(i ? null : window.nervix?.cast) ?? f[40 + people * 180 + i]];
    gl.uniform4fv(at.uBone, f, 40 + i * 180, 180);
    if (at.uLook !== undefined) gl.uniform1i(at.uLook, (i ? null : window.nervix?.cast) ?? f[40 + people * 180 + i]);
    if (at.uDye) gl.uniform1f(at.uDye, f[40 + people * 181 + i]);
    gl.bindVertexArray(body.vao);
    gl.drawElements(gl.TRIANGLES, body.tris, gl.UNSIGNED_INT, 0);
  }
}
let shaded = false, inside = 0;
function picture() {
  resize();
  blood.nervix_frame(state.at, state.n, canvas.width / canvas.height, frame.at, frame.n);
  const f = frame.view, view = f.subarray(0, 16), eye = f.subarray(16, 19), clock = f[19], light = f.subarray(20, 36);
  if (inside !== f[37]) { inside = f[37]; shaded = false; if (inside) rooms[inside] ??= shape(100 + inside, detail); }
  gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
  gl.useProgram(dark.p); gl.uniformMatrix4fv(dark.at.uView, false, light);
  gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 2.5);
  for (const t of shaded ? [folkShade] : [townShade, folkShade]) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, t.w, t.h); gl.clear(gl.DEPTH_BUFFER_BIT);
    if (t === townShade) drawTown(dark.at); else drawFolk(dark.at, f);
  }
  shaded = true;
  gl.disable(gl.POLYGON_OFFSET_FILL);
  gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo); gl.viewport(0, 0, scene.w, scene.h); gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
  gl.useProgram(solid.p);
  const at = solid.at;
  gl.uniformMatrix4fv(at.uView, false, view); gl.uniformMatrix4fv(at.uLight, false, light);
  gl.uniform3fv(at.uEye, eye); gl.uniform3fv(at.uSun, sun); gl.uniform1f(at.uTime, clock); gl.uniform1i(at.uRoom, inside);
  bind(0, townShade.depth, at.uTownShade); bind(1, folkShade.depth, at.uFolkShade); bind(2, signs, at.uSigns);
  drawFolk(at, f);
  gl.useProgram(skyProgram.p); gl.uniformMatrix4fv(skyProgram.at.uInverse, false, invert(view)); gl.uniform3fv(skyProgram.at.uEye, eye); gl.uniform3fv(skyProgram.at.uSun, sun); gl.uniform1f(skyProgram.at.uTime, clock);
  gl.bindVertexArray(nothing); gl.depthMask(false); gl.depthFunc(gl.LEQUAL); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthMask(true);
  gl.useProgram(solid.p); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); drawTown(at); gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(nothing); gl.useProgram(glow.p);
  gl.viewport(0, 0, glowA.w, glowA.h);
  for (let i = 0; i < 4; i++) {
    const [to, from] = i % 2 ? [glowB, glowA] : [glowA, i ? glowB : scene];
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo); bind(0, from.colour, glow.at.uPic); gl.uniform1i(glow.at.uCut, i ? 0 : 1);
    const wide = i < 2 ? 1.2 : 3.4;
    gl.uniform2f(glow.at.uStep, i % 2 ? 0 : wide / to.w, i % 2 ? wide / to.h : 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, corners.fbo); gl.viewport(0, 0, corners.w, corners.h); gl.useProgram(contact.p);
  const aspect = canvas.width / canvas.height;
  bind(0, scene.depth, contact.at.uDepth); gl.uniform2f(contact.at.uPixel, 1 / corners.w, 1 / corners.h); gl.uniform1f(contact.at.uAspect, aspect); gl.uniform1f(contact.at.uTan, f[36]); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.useProgram(last.p);
  bind(0, scene.colour, last.at.uPic); bind(1, glowB.colour, last.at.uGlow); bind(2, scene.depth, last.at.uDepth); bind(3, corners.colour, last.at.uContact);
  gl.uniform1f(last.at.uFade, f[38]); gl.uniform2f(last.at.uPixel, 1 / canvas.width, 1 / canvas.height); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
const others = meetOthers({
  slots: blood.nervix_mates(), place: (room) => text(60 + room),
  me: () => { const s = state.view; return { x: s[0], z: s[1], yaw: s[2], room: s[12], waves: s[11] > 0.3 }; },
  meet: (i, p) => blood.nervix_meet(state.at, state.n, i, p ? 1 : 0, p?.x ?? 0, p?.z ?? 0, p?.yaw ?? 0, p?.look ?? 0, p?.dye ?? 0),
  wave: (i) => blood.nervix_mate_waves(state.at, state.n, i),
  wear: (look, dye) => blood.nervix_wear(state.at, state.n, look, dye),
  tags: () => frame.view.subarray(40 + people * 182),
});
const ears = floats(8);
const sound = listen({
  rate: blood.nervix_sound_rate(),
  make: (id) => { const s = floats(blood.nervix_sound_len(id)); blood.nervix_sound(id, s.at, s.n); const copy = s.view.slice(); blood.blood_free(s.at, s.n * 4); return copy; },
  hear: () => { blood.nervix_hear(state.at, state.n, ears.at, ears.n); return ears.view; },
});
const door = $("door");
let spot = 0;
// At the desk the button opens the merchant's own site; everywhere else the game decides what it does.
const ask = () => { if (spot === 3 || spot === 5 || spot === 7) window.open(text(30 + spot), "_blank", "noopener"); else using = true; };
door.addEventListener("click", ask);
addEventListener("keydown", (e) => { if (!typing(e) && e.code === "KeyE" && !e.repeat && (spot === 3 || spot === 5 || spot === 7)) ask(); });
function play(dt) {
  const on = (...k) => (k.some((x) => keys.has(x)) ? 1 : 0);
  const right = on("KeyD", "ArrowRight") - on("KeyA", "ArrowLeft") + stick.x, ahead = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown") + stick.y;
  if (!moved && Math.hypot(right, ahead) > 0.1) { moved = true; setTimeout(() => { $("hint").style.opacity = 0; }, 2500); }
  input.view.set([right, ahead, on("ShiftLeft", "ShiftRight") || Math.hypot(stick.x, stick.y) > 0.97 ? 1 : 0, turn, tilt, zoom, waving || on("KeyF") ? 1 : 0, using || on("KeyE", "Enter") ? 1 : 0]);
  using = false; turn = tilt = zoom = 0;
  blood.nervix_step(state.at, state.n, input.at, input.n, dt);
  const now = blood.nervix_spot(state.at, state.n);
  if (now === spot) return;
  spot = now; door.hidden = !spot; $("hint").hidden = !!spot;
  if (spot) door.textContent = text(40 + spot) + (touch ? "" : "  (E)");
}
// For tests and pictures: step by hand and read the numbers.
window.nervix = { others, sound, state: () => state.view, play, picture, hold: false, facts: { corners: town.corners, triangles: (town.tris + looks.reduce((a, b) => a + b.tris, 0)) / 3, detail } };
let then = performance.now();
function tick(now) { if (!window.nervix.hold) { play(Math.min((now - then) / 1000, 0.05)); picture(); others.show(); sound.play(); } then = now; requestAnimationFrame(tick); }
picture();
window.nervix.facts.ready = Math.round(performance.now() - began);
$("load").classList.add("gone");
requestAnimationFrame(tick);
