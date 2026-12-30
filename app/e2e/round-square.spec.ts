import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { worldReady } from "./helpers/frames";

/**
 * The round square's walkable first version (?view=square, DEV only): it opens in both graphics
 * modes, a touch device gets the light square whatever its page width, and the evidence pictures,
 * frame rates and download sizes are written to docs/evidence/round-square. Phones here are emulated.
 */
const OUT = new URL("../../docs/evidence/round-square/", import.meta.url);
const PLOTS = (JSON.parse(readFileSync(new URL("../../assets/models/nervix_square.json", import.meta.url), "utf8")) as { plots: { id: string; door: number[] }[] }).plots;
const FPS_MS = 3000;
const LATER = /^(houses|north|casino|hills|sky(_light)?\.)/;
const MIN_TOUCH_PX = 44;
const FILES = /assets\/(models|textures)\//;

type Win = {
  __nervix: { info: { render: { drawCalls?: number; calls: number; triangles: number } }; domElement: HTMLCanvasElement };
  __nervixScene: { scene: SceneNode; camera: { projectionMatrix: unknown } };
  __nervixSquare?: { detail: string };
  __nervixQuality?: { tier: string; backend: string };
  __nervixPin?: unknown;
};
type SceneNode = { traverse: (visit: (o: any) => void) => void };

const DEVICES = [
  { name: "desktop", viewport: { width: 1600, height: 900 }, touch: false, detail: "full" },
  { name: "phone-portrait", viewport: { width: 390, height: 844 }, touch: true, detail: "light" },
  { name: "phone-landscape", viewport: { width: 844, height: 390 }, touch: true, detail: "light" },
  { name: "desktop-view-on-touch", viewport: { width: 1180, height: 820 }, touch: true, detail: "light" },
] as const;

const VIEWS = {
  "cafe-to-casino": { from: [-19.5, 2.1, 12.6], to: [0, 3.2, -9] },
  "casino-front": { from: [-4.5, 2.4, 4.5], to: [1.2, 4.9, -9] },
  "casino-side": { from: [15.2, 2.2, 1.2], to: [7, 3.4, -9] },
  "garden-wall": { from: [9, 2.2, 0.2], to: [18.5, 2, -5.5] },
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    return [`round-${i * 45}`, { from: [-12 + 4.6 * Math.sin(a), 2, 13 - 4.6 * Math.cos(a)], to: [-12 + 30 * Math.sin(a), 6, 13 - 30 * Math.cos(a)] }];
  })), // the full circle, seen from the fountain
  "top-down-plots": { from: [-4, 78, 12.51], to: [-4, 0, 12.5] },
} as const;

const save = (name: string, data: unknown) => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(new URL(name, OUT), `${JSON.stringify(data, null, 1)}\n`);
};
const shot = (page: Page, name: string) => page.screenshot({ path: new URL(name, OUT).pathname, type: "jpeg", quality: 88 });

/** Bytes of the square's own files, in the order they arrive. */
function countDownloads(page: Page) {
  const seen: { file: string; bytes: number }[] = [];
  page.on("response", async (r) => {
    if (!FILES.test(r.url()) || r.url().includes("import")) return;
    const body = await r.body().catch(() => null);
    if (body) seen.push({ file: r.url().split("/").pop()!.split("?")[0], bytes: body.length });
  });
  return seen;
}

async function open(page: Page, backend: string) {
  await page.context().addCookies([{ name: "nervix_session", value: "sess_fixture_visitor", domain: "127.0.0.1", path: "/" }]);
  await page.goto(`/?view=square&renderer=${backend}`);
  await page.locator("canvas").waitFor();
  await worldReady(page);
}

const fps = (page: Page) => page.evaluate((ms) => new Promise<number>((done) => {
  const times: number[] = [];
  const start = performance.now();
  const step = (t: number) => {
    times.push(t);
    if (t - start < ms) return requestAnimationFrame(step);
    const gaps = times.slice(1).map((v, i) => v - times[i]).sort((a, b) => a - b);
    done(+(1000 / gaps[gaps.length >> 1]).toFixed(1));
  };
  requestAnimationFrame(step);
}), FPS_MS);

/** Estimated GPU memory (MB): every texture with its smaller copies, and every vertex and index buffer. */
const gpuMemory = (page: Page) => page.evaluate(() => {
  const textures = new Map<string, number>();
  const buffers = new Map<unknown, number>();
  (window as unknown as Win).__nervixScene.scene.traverse((o) => {
    for (const a of [...Object.values(o.geometry?.attributes ?? {}), o.geometry?.index].filter(Boolean) as any[]) buffers.set(a.array ?? a.data?.array, (a.array ?? a.data?.array)?.byteLength ?? 0);
    for (const m of [o.material ?? []].flat()) for (const v of Object.values(m) as any[]) {
      if (v?.isTexture && v.image?.width) textures.set(v.source.uuid, v.image.width * v.image.height * 4 * (v.generateMipmaps ? 4 / 3 : 1));
    }
  });
  const mb = (m: Map<unknown, number>) => +([...m.values()].reduce((a, b) => a + b, 0) / 1e6).toFixed(1);
  return { textures: mb(textures), geometry: mb(buffers) };
});

/** Buttons a finger cannot hit well, and pairs of buttons lying on each other. */
const touchProblems = (page: Page) => page.evaluate((min) => {
  const shown = [...document.querySelectorAll<HTMLElement>("button, a[href]")].filter((b) => b.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && b.getBoundingClientRect().width > 0);
  const named = shown.map((el) => ({ el, name: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40), r: el.getBoundingClientRect() }));
  const small = named.filter(({ r }) => r.width < min || r.height < min).map(({ name, r }) => `${name} ${Math.round(r.width)}x${Math.round(r.height)}`);
  const off = named.filter(({ r }) => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map(({ name }) => name);
  const over = named.flatMap((a, i) => named.slice(i + 1).filter((b) => !a.el.contains(b.el) && !b.el.contains(a.el)
    && Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 2 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 2).map((b) => `${a.name} / ${b.name}`));
  return { small, off, over };
}, MIN_TOUCH_PX);

async function labelPlots(page: Page) {
  await page.evaluate((plots) => {
    const { camera } = (window as unknown as { __nervixScene: { camera: any } }).__nervixScene;
    const app = document.querySelector<HTMLElement>("canvas")!;
    const box = app.getBoundingClientRect();
    for (const plot of plots) {
      const at = camera.position.clone().set(plot.door[0], 0, plot.door[2]).project(camera);
      const label = document.createElement("div");
      label.textContent = plot.id;
      label.className = "plot-id";
      label.style.cssText = `position:fixed;z-index:99999;left:${box.left + ((at.x + 1) / 2) * box.width}px;top:${box.top + ((1 - at.y) / 2) * box.height}px;transform:translate(-50%,-50%);background:#fffdf4;color:#241b12;font:700 15px system-ui;padding:3px 7px;border-radius:6px`;
      document.body.append(label);
    }
  }, PLOTS);
}

for (const backend of ["webgpu", "webgl"]) for (const device of DEVICES) {
  test.describe(`${device.name} on ${backend}`, () => {
    test.use({ viewport: device.viewport, hasTouch: device.touch, isMobile: device.touch, deviceScaleFactor: device.touch ? 2 : 1 });

    test("the round square opens", async ({ page }) => {
      test.setTimeout(180_000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const files = countDownloads(page);
      const liveCasino: string[] = [];
      page.on("request", (r) => { if (r.url().includes("nervix_openpoker_facade.glb")) liveCasino.push(r.url()); });
      await open(page, backend);
      await expect.poll(() => files.filter((f) => LATER.test(f.file)).length, { timeout: 60_000 }).toBeGreaterThanOrEqual(8);
      await page.waitForTimeout(FPS_MS);
      const mb = (list: typeof files) => +(list.reduce((sum, f) => sum + f.bytes, 0) / 1e6).toFixed(2);
      const seen = await page.evaluate(() => {
        const w = window as unknown as Win;
        return { detail: w.__nervixSquare?.detail, tier: w.__nervixQuality?.tier, backend: w.__nervixQuality?.backend, render: { ...w.__nervix.info.render } };
      });
      const report = { ...seen, fps: await fps(page), firstLoadMb: mb(files.filter((f) => !LATER.test(f.file))), allMb: mb(files), gpuMb: await gpuMemory(page), touch: device.touch ? await touchProblems(page) : undefined, errors };
      save(`${device.name}-${backend}.json`, report);
      await shot(page, `${device.name}-${backend}.jpg`);
      if (device.name === "desktop") {
        await page.addStyleTag({ content: ".app > :not(:has(canvas)), .door-label { visibility: hidden !important; }" });
        for (const [name, view] of Object.entries(VIEWS)) {
          await page.evaluate((v) => { (window as unknown as Win).__nervixPin = v; }, view);
          await page.waitForTimeout(700);
          if (name === "top-down-plots") await labelPlots(page);
          await shot(page, `${name}-${backend}.jpg`);
        }
      }
      expect(errors).toEqual([]);
      expect(liveCasino, "the live casino front is neither loaded nor drawn over the new one").toEqual([]);
      expect(seen.backend).toBe(backend);
      expect(seen.detail).toBe(device.detail);
    });
  });
}
