// Run from app/: node --test src/input/latestListener.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { listenLatest } from "./latestListener.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
/** Source with comments removed, so a guard never passes or fails on prose. */
const code = (rel: string) => readFileSync(join(HERE, rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/**
 * What a re-render does to a listener an effect owns: the old one goes and a new one comes. When an
 * earlier listener of the same event causes that re-render, the event target has already fixed its
 * list for this event, so the old listener is gone and the new one is not heard: the key is lost.
 */
test("the rule being worked around: a listener swapped while its event is dispatched hears nothing", () => {
  const win = new EventTarget();
  const heard: string[] = [];
  const first = () => heard.push("first");
  const second = () => heard.push("second");
  win.addEventListener("keydown", () => {
    win.removeEventListener("keydown", first);
    win.addEventListener("keydown", second);
  });
  win.addEventListener("keydown", first);

  win.dispatchEvent(new Event("keydown"));

  assert.deepEqual(heard, [], "neither the old nor the new listener hears this event");
});

test("a key pressed while the handler changes is heard once, by the handler of the moment", () => {
  const win = new EventTarget();
  const heard: string[] = [];
  let handler = (_: Event) => heard.push("first");
  // An earlier listener of the same event re-renders the shell: from now on the handler is the second.
  win.addEventListener("keydown", () => {
    handler = () => heard.push("second");
  });
  listenLatest<Event>(win, "keydown", () => handler);

  win.dispatchEvent(new Event("keydown"));
  win.dispatchEvent(new Event("keydown"));

  assert.deepEqual(heard, ["second", "second"]);
});

test("the handler is given the event", () => {
  const win = new EventTarget();
  const seen: Event[] = [];
  listenLatest<Event>(win, "keydown", () => (e) => seen.push(e));
  const event = new Event("keydown");

  win.dispatchEvent(event);

  assert.deepEqual(seen, [event]);
});

test("it listens to its own event only, and stops for good when released", () => {
  const win = new EventTarget();
  let calls = 0;
  const release = listenLatest<Event>(win, "keydown", () => () => { calls += 1; });

  win.dispatchEvent(new Event("keyup"));
  assert.equal(calls, 0);
  win.dispatchEvent(new Event("keydown"));
  assert.equal(calls, 1);
  release();
  win.dispatchEvent(new Event("keydown"));

  assert.equal(calls, 1);
});

test("the shell keys listen once for the life of the shell and read the keys of the last render", () => {
  const shell = code("useShellKeys.ts");
  assert.match(shell, /useEffect\(\(\) => listenLatest<KeyboardEvent>\(window, "keydown", [\s\S]*?\), \[\]\);/, "one listener, never swapped by a re-render");
  assert.equal(shell.match(/addEventListener|removeEventListener/g), null, "no listener of its own that a re-render could swap");
  assert.match(shell, /latest\.current = k;/);
});
