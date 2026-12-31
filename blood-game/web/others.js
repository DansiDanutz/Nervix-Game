// Signing in, and the other players in the same place. Uses the same server as the live game (/api and /presence);
// without one the square still works, only alone. How people look and move is decided in Blood.
const $ = (id) => document.getElementById(id);
const BODIES = { a14_cafe_keeper: 1, a13_merchant: 5, ref3_artisan: 3 }, PRESETS = ["teal", "terracotta", "burgundy", "linen", "traveller", "sage"];
/** Look and dye from what the server says: a chosen body, else the clothes preset. */
export function dress(p) {
  const preset = Math.max(PRESETS.indexOf(p.preset), 0), look = Object.hasOwn(BODIES, p.body) ? BODIES[p.body] : preset;
  let n = 0;
  for (const c of String(p.id)) n = (n * 31 + c.charCodeAt(0)) % 997;
  return { look, dye: n % 5 };
}
const PROBLEMS = {
  no_such_user: "There is no account for that email yet. Choose Create account.", email_taken: "There is already an account for that email. Choose Sign in.",
  invalid_email: "That email address doesn't look right.", mismatch: "That code doesn't match. Check it and try again.", expired: "That code has expired. Ask for a new one.",
  already_used: "That code was already used. Ask for a new one.", no_code: "Ask for a new code first.", too_many_attempts: "Too many wrong tries. Ask for a new code.", too_many_requests: "Too many tries. Wait a moment, then try again.",
  identity_requires_database: "Signing in isn't available right now.", devcode_local_only: "Signing in isn't available on this address yet.", client_unattributed: "Signing in isn't available right now.",
};
const START_AGAIN = new Set(["expired", "already_used", "no_code", "too_many_attempts", "no_such_user"]);

async function call(path, body) {
  const res = await fetch(`/api${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const said = await res.json();
  if (!res.ok || said?.error) throw Object.assign(new Error(said?.error ?? "failed"), { code: said?.error });
  return said;
}

export function meetOthers(game) {
  let socket = null, self = null, place = null, joined = false, room = new Map(), tries = 0, seq = 0, sent = "", sentAt = 0, waved = false, retryAt = 0, refused = false, online = false;
  const slots = Array(game.slots).fill(null);
  const labels = slots.map(() => { const el = document.createElement("span"); el.hidden = true; $("names").append(el); return el; });
  const say = (m) => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m)); };

  /** The nearest players get a body; somebody already shown keeps theirs. */
  function seat() {
    const me = game.me(), near = [...room.values()].filter((p) => p.id !== self).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z)).slice(0, slots.length);
    const keep = new Set(near.map((p) => p.id));
    slots.forEach((id, i) => { if (id && !keep.has(id)) { slots[i] = null; game.meet(i, null); } });
    for (const p of near) {
      let i = slots.indexOf(p.id);
      if (i < 0) { i = slots.indexOf(null); slots[i] = p.id; }
      game.meet(i, { ...p, ...dress(p) });
      if (labels[i].textContent !== p.name) labels[i].textContent = p.name;
    }
  }
  function empty() { room = new Map(); seat(); }
  function hear(m) {
    if (m.type === "welcome") { self = m.id; joined = true; }
    if (m.type === "emote") { const i = slots.indexOf(m.id); if (i >= 0) game.wave(i); return; }
    if (m.type === "error") { if (m.place === place) { refused = m.message === "unknown place"; retryAt = performance.now() + 3000; empty(); } return; }
    if (m.place !== place) return;
    if (m.type === "welcome" || m.type === "players") room = new Map();
    else if (m.type !== "delta") return;
    for (const id of m.left ?? []) room.delete(id);
    for (const p of m.players ?? []) if (p.place === place) room.set(p.id, p);
    const mine = room.get(self);
    if (mine) { const { look, dye } = dress(mine); game.wear(look, dye); }
    seat();
  }
  function connect() {
    socket?.close();
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/presence`);
    socket = ws; self = null; joined = false; place = null; seq = 0; sent = ""; retryAt = 0; refused = false;
    empty();
    ws.onopen = () => { tries = 0; };
    ws.onmessage = (e) => { if (socket !== ws) return; try { hear(JSON.parse(e.data)); } catch { /* not for us */ } };
    ws.onclose = () => { if (socket !== ws) return; socket = null; empty(); tries = Math.min(tries + 1, 8); setTimeout(() => { if (!socket) connect(); }, tries * 1000); };
  }
  /** Ten times a second at most: which place, where, and a wave. */
  function tell(now) {
    if (socket?.readyState !== WebSocket.OPEN) return;
    const me = game.me(), here = game.place(me.room);
    if (here !== place || (retryAt && now > retryAt && !refused)) { place = here; retryAt = 0; refused = false; sent = ""; empty(); say(joined ? { type: "place", place } : { type: "join", place }); return; }
    if (!joined) return;
    if (me.waves && !waved) say({ type: "emote", emote: "wave" });
    waved = me.waves;
    if (now - sentAt < 100) return;
    const at = { x: Math.round(me.x * 100) / 100, z: Math.round(me.z * 100) / 100, yaw: Math.round(Math.atan2(Math.sin(me.yaw), Math.cos(me.yaw)) * 1000) / 1000 }, key = JSON.stringify(at);
    if (key === sent) return;
    sent = key; sentAt = now;
    say({ type: "move", ...at, seq: ++seq, place });
  }
  function show() {
    if (!online) return;
    tell(performance.now());
    const tags = game.tags();
    labels.forEach((el, i) => {
      const clear = slots[i] ? tags[i * 3 + 2] : 0;
      el.hidden = clear < 0.03;
      if (el.hidden) return;
      el.style.opacity = clear.toFixed(2);
      el.style.transform = `translate(${(tags[i * 3] * innerWidth).toFixed(1)}px,${(tags[i * 3 + 1] * innerHeight).toFixed(1)}px) translate(-50%,-100%)`;
    });
  }

  // Signing in: an email, then the code sent to it.
  const box = $("sign");
  let fresh = false, waiting = false, named = null;
  function who(me) {
    named = me?.userId ? me.displayName || "Traveler" : null;
    $("me").hidden = !named; $("me").textContent = named ?? ""; $("enter").textContent = named ? "Sign out" : "Sign in";
  }
  function step(problem = "") {
    $("sign-title").textContent = waiting ? "Enter your code" : fresh ? "Create your account" : "Sign in to Nervix";
    $("name-row").hidden = waiting || !fresh; $("email-row").hidden = waiting; $("code-row").hidden = !waiting;
    $("go").textContent = waiting ? "Continue" : "Get a code"; $("swap").textContent = waiting ? "Use another email" : fresh ? "Sign in" : "Create account";
    if (!waiting) $("sign-text").textContent = "We'll send a 6-digit code to your email. No password needed.";
    $("wrong").hidden = !problem; $("wrong").textContent = problem;
    $(waiting ? "code" : fresh && !$("name").value ? "name" : "email").focus();
  }
  $("enter").addEventListener("click", async () => {
    if (!named) { waiting = false; $("code").value = ""; box.showModal(); step(); return; }
    $("enter").disabled = true;
    try { await call("/auth/logout", {}); who(null); connect(); } catch { $("me").textContent = "Couldn't sign out. Try again."; }
    $("enter").disabled = false;
  });
  $("close").addEventListener("click", () => box.close());
  $("swap").addEventListener("click", () => { if (waiting) waiting = false; else fresh = !fresh; step(); });
  $("sign-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("go").disabled) return;
    $("go").disabled = true;
    const email = $("email").value.trim();
    try {
      if (waiting) {
        const done = await call("/auth/verify", { email, code: $("code").value.trim() });
        if (done.verified !== true || !done.userId) throw new Error("not verified");
        who(done); box.close(); connect();
      } else {
        const name = $("name").value.trim(), sentTo = await call(fresh ? "/auth/signup" : "/auth/login", fresh && name ? { email, displayName: name } : { email });
        if (!sentTo.devCode && !sentTo.emailed) throw new Error("no code");
        waiting = true; $("code").value = "";
        // A test server has no email, and hands the code over instead.
        $("sign-text").textContent = sentTo.devCode ? `This is a test server, so no email is sent. Your code is ${sentTo.devCode}.` : `We sent a code to ${email}.`;
        step();
      }
    } catch (error) {
      if (START_AGAIN.has(error.code)) waiting = false;
      if (error.code === "no_such_user") fresh = true;
      if (error.code === "email_taken") fresh = false;
      step(PROBLEMS[error.code] ?? "That didn't work. Please try again.");
    }
    $("go").disabled = false;
  });

  call("/me").then((me) => { if (!("userId" in me)) return; online = true; $("who").hidden = false; who(me); connect(); }).catch(() => { /* no server here: play alone */ });
  return { show, room: () => [...room.values()], slots, self: () => self };
}
