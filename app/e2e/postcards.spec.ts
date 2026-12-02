import { test, expect, type Page, type Request } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { postcardFailureMessage, postcardSize, type PostcardSize } from "../src/world/postcard.ts";
import { nextFrame } from "./helpers/frames";
import { walkOffSpawn } from "./helpers/newVisitor";
import { dragLook, layout, placeOf, player, signInAs, walkToTestBuilderDoor } from "./helpers/walk";

/**
 * W5 postcards: photo mode and the saved PNG, per renderer backend (`?renderer=`, checked against
 * the canvas `data-backend`). Neither renderer keeps its drawing buffer, so the picture is copied
 * in the task of a draw (src/ui/postcardCapture.ts); the saved file is read back here to prove the
 * copy is the drawn square on WebGPU and on WebGL, not a blank frame, and that it is what the
 * screen showed. The pixel checks hold on SwiftShader too, so they are never skipped; only WebGPU
 * is, where the browser has no hardware adapter.
 *
 * A fresh visitor enters through the normal gate. Nothing of the feature is on the page until P or
 * the menu entry is used (AGENTS.md, the first untouched frame rule).
 */
const BACKENDS = ["webgpu", "webgl"] as const;

type Rgb = readonly [number, number, number];
type Image = { width: number; height: number; data: Buffer };
type Region = { x: number; y: number; width: number; height: number };
type CompileRecord = { source: string; outcome: string };

/** A drawn square has thousands of colours; a blank frame has one (first-draw-stall.spec.ts uses the same floor). */
const MIN_DRAWN_COLOURS = 200;
const COLOUR_SAMPLE_STEP = 7;
/** The band's paper (PAPER in src/ui/postcardCapture.ts). */
const PAPER: Rgb = [0xf6, 0xef, 0xe0];
/** Most of the band is clear paper (0.90 measured); the rest is the caption's ink and its soft edges. */
const MIN_PAPER_SHARE = 0.6;
/** Middle of the view, clear of the frame, the bar and the caption: where the file is compared with the screen. */
const CENTRE: Region = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
const GRID = { columns: 8, rows: 4 };
/**
 * Mean difference per colour channel (0-255) between the file and the screen over the centre grid.
 * Measured 0.13-0.24 on the GPU (three runs per backend) and 0.03 on SwiftShader: water, walkers
 * and a breathing avatar move between the two reads. A blank or unrelated picture differs by tens.
 */
const MAX_SCREEN_DIFFERENCE = 8;
/** Chromium may report the blob: link the file is saved through; it never leaves the browser. */
const LOCAL_SCHEMES = /^(blob|data):/;

const compiles = (page: Page) => page.evaluate(() => (window as unknown as { __nervixCompile?: CompileRecord[] }).__nervixCompile ?? []);
const arrivalLoaded = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nervixArrival?: { loaded: boolean } }).__nervixArrival?.loaded ?? false);
const canvasPixels = (page: Page) => page.locator("canvas").evaluate((c: HTMLCanvasElement) => ({ width: c.width, height: c.height }));
const focusedText = (page: Page) => page.evaluate(() => (document.activeElement === document.body ? "" : document.activeElement?.textContent ?? ""));

const pixel = (image: Image, x: number, y: number): Rgb => {
  const i = (y * image.width + x) * 4;
  return [image.data[i], image.data[i + 1], image.data[i + 2]];
};

/** Distinct RGB values among every COLOUR_SAMPLE_STEP-th pixel of a region. */
function distinctColours(image: Image, region: Region): number {
  const seen = new Set<number>();
  for (let y = region.y; y < region.y + region.height; y++) {
    for (let x = region.x + (y % COLOUR_SAMPLE_STEP); x < region.x + region.width; x += COLOUR_SAMPLE_STEP) {
      const [r, g, b] = pixel(image, x, y);
      seen.add((r << 16) | (g << 8) | b);
    }
  }
  return seen.size;
}

/** Share of a region's pixels that are exactly `colour`. */
function shareOf(image: Image, region: Region, colour: Rgb): number {
  let hits = 0;
  for (let y = region.y; y < region.y + region.height; y++) {
    for (let x = region.x; x < region.x + region.width; x++) {
      const [r, g, b] = pixel(image, x, y);
      if (r === colour[0] && g === colour[1] && b === colour[2]) hits += 1;
    }
  }
  return hits / (region.width * region.height);
}

/** Mean colour of each cell of a GRID laid over a region. */
function cellMeans(image: Image, region: Region): Rgb[] {
  const cellWidth = Math.floor(region.width / GRID.columns);
  const cellHeight = Math.floor(region.height / GRID.rows);
  const means: Rgb[] = [];
  for (let row = 0; row < GRID.rows; row++) {
    for (let column = 0; column < GRID.columns; column++) {
      const sum = [0, 0, 0];
      for (let y = 0; y < cellHeight; y++) {
        for (let x = 0; x < cellWidth; x++) {
          const p = pixel(image, region.x + column * cellWidth + x, region.y + row * cellHeight + y);
          sum[0] += p[0];
          sum[1] += p[1];
          sum[2] += p[2];
        }
      }
      const count = cellWidth * cellHeight;
      means.push([sum[0] / count, sum[1] / count, sum[2] / count]);
    }
  }
  return means;
}

/** Mean absolute difference per channel between two sets of cell means. */
function meanDifference(a: Rgb[], b: Rgb[]): number {
  const total = a.reduce((sum, cell, i) => sum + Math.abs(cell[0] - b[i][0]) + Math.abs(cell[1] - b[i][1]) + Math.abs(cell[2] - b[i][2]), 0);
  return total / (a.length * 3);
}

/** A region given in shares of a size, in that size's pixels. */
const scaled = (size: { width: number; height: number }, share: Region): Region => ({
  x: Math.round(size.width * share.x),
  y: Math.round(size.height * share.y),
  width: Math.round(size.width * share.width),
  height: Math.round(size.height * share.height),
});
const whole = (image: Image): Region => ({ x: 0, y: 0, width: image.width, height: image.height });

async function enterAsFreshVisitor(page: Page, tag: string, query = "") {
  await page.goto(`/${query}`);
  await page.getByRole("button", { name: /new here/i }).click();
  await page.getByLabel("Email").fill(`postcard_${tag}_${Date.now()}@fixture.nervix.invalid`);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  const code = (await page.locator(".gate__hint strong").textContent())?.trim() ?? "";
  await page.getByPlaceholder("6-digit code").fill(code);
  await page.getByRole("button", { name: "Verify" }).click();
}

/** The square is drawn, not just loaded: its precompile is over and the frame loop runs. */
async function squareDrawn(page: Page) {
  await page.locator("canvas").waitFor();
  await expect.poll(() => arrivalLoaded(page), { timeout: 60_000, message: "arrival GLB never appeared" }).toBe(true);
  await expect
    .poll(async () => (await compiles(page)).some((c) => c.source === "square" && c.outcome === "compiled"), { timeout: 60_000, message: "the square was never precompiled" })
    .toBe(true);
  await expect.poll(() => player(page), { timeout: 30_000 }).not.toBeNull();
  const before = (await player(page))!.t;
  await expect.poll(async () => (await player(page))!.t, { timeout: 5_000, message: "the frame loop is not running" }).toBeGreaterThan(before);
  await page.waitForLoadState("networkidle");
}

const hudPieces = (page: Page) => [
  page.locator(".hud"),
  page.getByTestId("hint-stack"),
  page.getByTestId("player-chat"),
  page.getByTestId("side-menu"),
  page.getByTestId("repo-badge"),
];
const postcard = (page: Page) => page.getByTestId("postcard");
const saveButton = (page: Page) => page.getByRole("button", { name: "Save postcard", exact: true });
const doneButton = (page: Page) => page.getByRole("button", { name: "Done", exact: true });

interface Saved {
  fileName: string;
  file: Image;
  /** The size the model gives the canvas the picture was taken from. */
  size: PostcardSize;
  /** Every request the page made while saving, as "METHOD url". */
  requests: string[];
}

/** Saves the postcard through the button, catches the download and reads the PNG back. */
async function saveAndRead(page: Page): Promise<Saved> {
  const canvas = await canvasPixels(page);
  const requests: string[] = [];
  const onRequest = (request: Request) => requests.push(`${request.method()} ${request.url()}`);
  page.on("request", onRequest);
  const [download] = await Promise.all([page.waitForEvent("download"), saveButton(page).click()]);
  const fileName = download.suggestedFilename();
  await expect(page.getByTestId("postcard-status")).toHaveText(`Saved ${fileName}`);
  const file: Image = PNG.sync.read(readFileSync(await download.path()));
  page.off("request", onRequest);
  return { fileName, file, size: postcardSize(canvas.width, canvas.height)!, requests };
}

for (const wanted of BACKENDS) {
  test(`P hides the HUD and saves the drawn square as a postcard on ${wanted}, without a network request`, async ({ page }) => {
    await enterAsFreshVisitor(page, wanted, `?renderer=${wanted}`);
    await squareDrawn(page);
    const backend = await page.locator("canvas").getAttribute("data-backend");
    test.skip(wanted === "webgpu" && backend !== "webgpu", `no hardware WebGPU adapter in this browser (drew ${backend})`);
    expect(backend, "the forced renderer backend is the one drawing").toBe(wanted);

    // The first untouched frame: nothing of the postcard is on the page.
    await expect(postcard(page)).toHaveCount(0);
    await expect(page.locator(".app")).not.toHaveClass(/is-postcard/);
    for (const piece of hudPieces(page)) await expect(piece).toBeVisible();

    await page.keyboard.press("p");
    await expect(postcard(page)).toBeVisible();
    for (const piece of hudPieces(page)) await expect(piece).toBeHidden();
    // The traveller arrives on the Compass Rose (world/landmarks.ts), so the postcard is from there.
    await expect(page.getByTestId("postcard-caption")).toHaveText("Greetings from The Compass Rose, Fountain Square · Nervix World");
    await expect(saveButton(page)).toBeFocused();
    await expect(page.getByTestId("postcard-status")).toHaveAttribute("role", "status");
    await expect(page.getByTestId("postcard-status")).toHaveText("");

    const screen: Image = PNG.sync.read(await page.screenshot({ clip: scaled(page.viewportSize()!, CENTRE) }));
    const { fileName, file, size, requests } = await saveAndRead(page);

    expect(fileName).toMatch(/^nervix-world-the-compass-rose-\d{8}-\d{4}\.png$/);
    expect(requests.filter((r) => !LOCAL_SCHEMES.test(r.split(" ")[1])), "saving a postcard sends nothing").toEqual([]);

    // The file is the size the model gives this canvas: its pixels with the caption band under them.
    expect({ width: file.width, height: file.height }).toEqual({ width: size.width, height: size.height });
    const picture: Region = { x: 0, y: 0, ...size.picture };
    const band: Region = { x: 0, y: size.band.top, width: size.width, height: size.band.height };

    // The picture is the drawn square, not one flat colour, and it is what the screen showed.
    expect(distinctColours(file, picture), `the picture on ${backend} is a drawn frame`).toBeGreaterThan(MIN_DRAWN_COLOURS);
    const difference = meanDifference(cellMeans(file, scaled(size.picture, CENTRE)), cellMeans(screen, whole(screen)));
    expect(difference, `the picture on ${backend} is the frame on screen`).toBeLessThan(MAX_SCREEN_DIFFERENCE);

    // The band is paper with the caption written on it.
    expect(pixel(file, 2, size.band.top + 2)).toEqual(PAPER);
    expect(shareOf(file, band, PAPER)).toBeGreaterThan(MIN_PAPER_SHARE);
    expect(distinctColours(file, band), "the caption is written on the band").toBeGreaterThan(2);

    // Walking and looking keep working, so the shot can be framed.
    const yawBefore = (await player(page))!.yaw;
    await dragLook(page, 120);
    expect(Math.abs((await player(page))!.yaw - yawBefore)).toBeGreaterThan(0.3);
    await walkOffSpawn(page);
    await expect(postcard(page)).toBeVisible();

    // Esc leaves, and everything is back.
    await page.keyboard.press("Escape");
    await expect(postcard(page)).toHaveCount(0);
    await expect(page.locator(".app")).not.toHaveClass(/is-postcard/);
    for (const piece of hudPieces(page)) await expect(piece).toBeVisible();
    await expect(page.getByTestId("place-hint")).toHaveAttribute("data-place", "plaza");
  });
}

test("the menu entry opens photo mode, a failed save says why, Done gives focus back, and P never fires while typing", async ({ page }) => {
  await enterAsFreshVisitor(page, "menu");
  await squareDrawn(page);
  const menu = page.getByTestId("side-menu");
  const entry = page.getByRole("button", { name: "Postcard (P)", exact: true });

  // The entry sits in the collapsed menu: not on the first frame.
  await expect(entry).toHaveCount(0);
  await menu.click();
  await entry.click();
  await expect(postcard(page)).toBeVisible();
  await expect(menu).toBeHidden();
  await expect(saveButton(page)).toBeFocused();

  // A picture that cannot be taken says so in plain words (here the world's canvas is not found), and Save works again after.
  const status = page.getByTestId("postcard-status");
  const backend = (await page.locator("canvas").getAttribute("data-backend"))!;
  await page.locator("canvas").evaluate((c) => c.removeAttribute("data-backend"));
  await saveButton(page).click();
  await expect(status).toHaveText(postcardFailureMessage("no-canvas"));
  await expect(postcard(page)).toHaveAttribute("data-phase", "failed");
  await page.locator("canvas").evaluate((c, value) => c.setAttribute("data-backend", value), backend);
  const [download] = await Promise.all([page.waitForEvent("download"), saveButton(page).click()]);
  await expect(status).toHaveText(`Saved ${download.suggestedFilename()}`);
  await expect(postcard(page)).toHaveAttribute("data-phase", "saved");

  // Done: the menu is open as it was left, and focus is back on the button that opened photo mode.
  await doneButton(page).click();
  await expect(postcard(page)).toHaveCount(0);
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(entry).toBeFocused();

  // P on, P off: nothing had focus, so nothing takes it afterwards.
  await menu.click();
  await menu.blur();
  await page.keyboard.press("p");
  await expect(saveButton(page)).toBeFocused();
  await page.keyboard.press("p");
  await expect(postcard(page)).toHaveCount(0);
  expect(await focusedText(page)).toBe("");

  // Typing a p into the chat is a letter, not photo mode.
  await page.getByTestId("player-chat-input").focus();
  await page.keyboard.type("postcards please");
  await expect(postcard(page)).toHaveCount(0);
  await expect(page.getByTestId("player-chat-input")).toHaveValue("postcards please");

  // The chat draft survives photo mode: its pieces are hidden, not thrown away.
  await page.keyboard.press("Escape");
  await page.keyboard.press("p");
  await expect(page.getByTestId("player-chat")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(postcard(page)).toHaveCount(0);
  await expect(page.getByTestId("player-chat-input")).toHaveValue("postcards please");
});

test("inside a house the postcard is from the merchant's house, and Esc leaves photo mode before the house", async ({ page }) => {
  await signInAs(page, "sess_fixture_visitor");
  await walkToTestBuilderDoor(page, await layout(page));
  await page.keyboard.press("e");
  await expect.poll(() => placeOf(page)).toBe("house:slot-12");
  await expect(page.getByTestId("house-panel")).toBeVisible();
  // A new place draws on a new canvas with a new renderer: wait until the room is on it.
  await page.locator("canvas[data-backend]").waitFor();
  await nextFrame(page);

  await page.keyboard.press("p");
  await expect(page.getByTestId("postcard-caption")).toHaveText("Greetings from Test Builder · Nervix World");
  await expect(page.getByTestId("house-panel")).toBeHidden();

  // A house draws straight to the canvas (no post chain owns the frame): the same copy holds a picture.
  const { fileName, file, size } = await saveAndRead(page);
  expect(fileName).toMatch(/^nervix-world-test-builder-\d{8}-\d{4}\.png$/);
  expect({ width: file.width, height: file.height }).toEqual({ width: size.width, height: size.height });
  expect(distinctColours(file, { x: 0, y: 0, ...size.picture })).toBeGreaterThan(MIN_DRAWN_COLOURS);

  await page.keyboard.press("Escape");
  await expect(postcard(page)).toHaveCount(0);
  expect(await placeOf(page), "the first Esc only left photo mode").toBe("house:slot-12");
  await expect(page.getByTestId("house-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect.poll(() => placeOf(page)).toBe("plaza");
});
