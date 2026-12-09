// The desk outlives its GPU device (#896, ADR 0415): when the device is lost the window makes
// another, its pipelines, glyphs and the surfaces' textures with it, asks every live page to paint
// again, and the windows draw as before, in the same process with the same pages. The development
// command `compositor_input { lose: true }` loses the device (`device.destroy()`), and
// `compositor_stats` says how many devices were made and what each surface's texture is. The second
// loss comes within a minute of the first: where there is no software adapter (macOS) the desk
// starts again instead (ADR 0202), so this file loses one device only.
import { expect } from "@wdio/globals";
import { feed, inSurface, shellCommand } from "../support/compositor";
import { shellReady } from "../support/desk";
import { HEADLESS_VAR } from "../support/driver";
import { difference, settled } from "../support/pixels";
import { clearDesk, deskNow, onScreen, rectOf } from "../support/windows";

const TERMINAL = "endue.terminal";
const HOST = "main.endue-terminal";

type Counts = { paints: number } | null;
type Pages = Record<string, { texture: number[] | null; counts: Counts; state: string }>;
interface Stats {
  gpu: { made: number; faults: number; layers: number | null };
  surfaces: Pages;
  pages: Pages;
}

const stats = () => shellCommand<Stats>("compositor_stats");

/** The live surfaces and window pages with no picture on the device in use. */
function bare(s: Stats): string[] {
  return Object.entries({ ...s.surfaces, ...s.pages })
    .filter(([, page]) => page.state === "Live { hidden: false }" && !page.texture)
    .map(([surface]) => surface);
}

describe("gpu lost: the desk draws on another device (#896)", () => {
  before(async function () {
    await shellReady();
    await clearDesk([TERMINAL]);
    await feed([{ type: "windowFocused", focused: true }]);
    if ((await browser.execute(() => document.visibilityState)) !== "visible") this.skip();
    await browser.waitUntil(async () => bare(await stats()).length === 0, {
      timeoutMsg: "a live surface never painted",
    });
  });

  it("with the same windows, pages and process", async () => {
    const desk = await deskNow();
    const win = onScreen(desk).find((w) => w.panes.some((p) => p.app === TERMINAL));
    if (!win) throw new Error("Terminal's window is not on the desk");
    await browser.execute(() => {
      (window as unknown as { __kept: string }).__kept = "desk";
    });
    await inSurface(HOST, "(globalThis.__kept = 'terminal')");
    const before = await settled(desk.screen.w);
    const first = await stats();
    expect(first.gpu.made).toBe(1);

    await shellCommand("compositor_input", { lose: true });
    await browser.waitUntil(
      async () => {
        const now = await stats();
        return now.gpu.made === 2 && bare(now).length === 0;
      },
      { timeout: 15_000, timeoutMsg: "the windows did not draw on a second device" },
    );

    const after = await settled(desk.screen.w);
    // The window's frame, title and app, where Eris's figure and the clock are not.
    const changed = difference(before, rectOf(win), after, rectOf(win), { inset: 12 });
    expect(changed).toBeLessThan(0.02);
    const now = await stats();
    expect(now.gpu).toEqual({ ...now.gpu, made: 2, faults: 0 });
    // The lost device's layer is taken out of the window once the new one's shows a frame. A headless
    // desk has no surface in its window, so no layer.
    if (process.platform === "darwin")
      expect(now.gpu.layers).toBe(process.env[HEADLESS_VAR] ? 0 : 1);
    const kept = await browser.execute(() => (window as unknown as { __kept?: string }).__kept);
    expect(kept).toBe("desk");
    expect(await inSurface<string>(HOST, "globalThis.__kept")).toBe("terminal");
  });

  it("and a page that changes after it is drawn anew", async () => {
    const painted = async () => (await stats()).surfaces[HOST]?.counts?.paints ?? 0;
    const was = await painted();
    await inSurface(HOST, "(document.body.style.outline = '3px solid rgb(1, 2, 3)')");
    await browser.waitUntil(async () => (await painted()) > was, {
      timeoutMsg: "the app painted nothing after the device was made again",
    });
  });
});
