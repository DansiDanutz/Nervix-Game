// Plays what Blood makes: it works out every sound, how loud each is, and when a foot lands.
const button = document.getElementById("mute");
const kept = { get: () => { try { return localStorage.getItem("nervix-quiet") === "1"; } catch { return false; } }, set: (q) => { try { localStorage.setItem("nervix-quiet", q ? "1" : "0"); } catch { /* private window */ } } };

export function listen({ rate, make, hear }) {
  let quiet = kept.get(), air = null, all = null, water = null, side = null, square = null, room = 0, roomGain = null, steps = null, doors = 0;
  const made = new Map(), level = (g, to, soon = 0.15) => g.gain.setTargetAtTime(to, air.currentTime, soon);
  function get(id) {
    if (!made.has(id)) { const s = make(id), b = air.createBuffer(1, s.length, rate); b.copyToChannel(s, 0); made.set(id, b); }
    return made.get(id);
  }
  function loop(id, to) {
    const from = air.createBufferSource(), gain = air.createGain();
    from.buffer = get(id); from.loop = true; gain.gain.value = 0; from.connect(gain).connect(to); from.start();
    gain.stop = () => { level(gain, 0); from.stop(air.currentTime + 1); };
    return gain;
  }
  function once(id, loud) {
    const from = air.createBufferSource(), gain = air.createGain();
    from.buffer = get(id); from.playbackRate.value = 0.94 + Math.random() * 0.12; gain.gain.value = loud; from.connect(gain).connect(all); from.start();
  }
  // Browsers allow sound only after a tap or a key.
  function wake() {
    if (quiet) return;
    if (!air) {
      const Air = window.AudioContext ?? window.webkitAudioContext;
      if (!Air) return;
      air = new Air(); all = air.createGain(); all.gain.value = 0; all.connect(air.destination);
      side = air.createStereoPanner ? air.createStereoPanner() : air.createGain(); side.connect(all);
      water = loop(0, side); square = loop(1, all);
    }
    if (air.state !== "running") air.resume().catch(() => {});
    level(all, 0.8, 0.4);
  }
  const paint = () => { button.setAttribute("aria-pressed", String(quiet)); button.title = quiet ? "Turn sound on" : "Turn sound off"; button.setAttribute("aria-label", "Mute sound"); };
  button.addEventListener("click", () => { quiet = !quiet; kept.set(quiet); paint(); if (quiet) { if (air) level(all, 0, 0.05); } else wake(); });
  for (const k of ["pointerup", "keydown"]) addEventListener(k, (e) => { if (!e.composedPath().includes(button)) wake(); });
  document.addEventListener("visibilitychange", () => { if (!air) return; if (document.hidden) air.suspend(); else if (!quiet) air.resume().catch(() => {}); });
  paint();
  return {
    facts: () => ({ on: air?.state ?? "none", quiet, room, made: [...made.keys()], loud: all?.gain.value ?? 0 }),
    play() {
      if (!air || quiet) return;
      const h = hear();
      level(water, h[0] * 0.55); if (side.pan) side.pan.setTargetAtTime(h[1], air.currentTime, 0.15); level(square, h[2] * 1.3);
      if (h[3] !== room) { roomGain?.stop(); room = h[3]; roomGain = room ? loop(1 + room, all) : null; }
      if (roomGain) level(roomGain, h[4] * 1.7);
      if (steps !== null && h[5] !== steps) once((room ? 12 : 8) + (h[5] % 4), h[7] * 0.45);
      if (steps !== null && h[6] !== doors) once(16, 0.5);
      steps = h[5]; doors = h[6];
    },
  };
}
