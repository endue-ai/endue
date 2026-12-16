// System surfaces (#55, ADR 0160): the desk is the compositor and its system surfaces. What stays
// web of the shell runs in browsers with fixed callers (the desk's own page and the palette's), and the compositor places them in its system layer, above every window: the
// desk's parts whole, the dock's surface under them, an overlay's (the palette) over them. The
// palette's overlay shows where the desk's talk line cannot ask (ADR 0732), as under a dialog. No app
// runs in the desk's page: the runtime keeps only each app surface's place there, and its app
// host talks to each app's own browser through the shell. Read through the shell's development
// command `compositor_stats` and the pages' DOM; keys and the pointer are fed as winit would hand them
// over.
import { browser, expect } from "@wdio/globals";
import { feed, inputState, keyPress, shellCommand } from "../support/compositor";
import { shellReady } from "../support/desk";
import { inWindowPage } from "../support/pages";
import { deskNow, onScreen, openApps, run } from "../support/windows";

interface Stats {
  system: {
    surfaces: Array<{ id: string; role: string; caller: string }>;
    parts: string[];
    /** The system layer back to front: the page's own app surfaces by app, its page as desk. */
    order: string[];
    apps: Array<{ app: string; shown: boolean; layer: string }>;
  };
  surfaces: Record<string, { app: string; asleep: boolean; counts: { paints: number } }>;
  relayed: [number, number];
}

const stats = () => shellCommand<Stats>("compositor_stats");

/** The DevTools pages the desk has, by URL. */
async function pages(): Promise<string[]> {
  const main = await browser.getWindowHandle();
  const urls: string[] = [];
  for (const handle of await browser.getWindowHandles()) {
    await browser.switchToWindow(handle);
    urls.push(await browser.getUrl());
  }
  await browser.switchToWindow(main);
  return urls;
}

/** What the desk's own page holds where apps show: frames, and surfaces' places by host. */
/** The frames and surface places a page holds. */
const holds = () =>
  browser.execute(() => ({
    frames: document.querySelectorAll("iframe").length,
    places: [...document.querySelectorAll<HTMLElement>("[data-surface-host]")].map(
      (p) => p.dataset.surfaceHost ?? "",
    ),
  }));

/** What the desk's page and each window's own page (ADR 0201) hold, together. */
async function pageHolds() {
  const all = await holds();
  for (const w of onScreen(await deskNow())) {
    const own = await inWindowPage(w.id, holds);
    all.frames += own?.frames ?? 0;
    all.places.push(...(own?.places ?? []));
  }
  return all;
}

describe("system surfaces: the desk is the compositor and its system surfaces", () => {
  before(async () => {
    await shellReady();
    await openApps("endue.notes");
    await feed([{ type: "windowFocused", focused: true }]);
  });

  it("starts the compositor, then the Desk and Search Desk system surfaces", async () => {
    const { system } = await stats();
    expect(system.surfaces).toEqual([
      { id: "desk", role: "Main", caller: "desk" },
      { id: "palette", role: "Palette", caller: "palette" },
    ]);
    const urls = await pages();
    expect(urls.filter((url) => url.startsWith("desk-app://app/index.html")).sort()).toEqual([
      "desk-app://app/index.html",
      "desk-app://app/index.html?view=palette",
    ]);
  });

  it("holds no app in the desk's page: each app's page is a browser of its own, reached through the shell", async () => {
    const held = await pageHolds();
    expect(held.frames).toBe(0);
    expect(held.places.length).toBeGreaterThan(0);
    const s = await stats();
    const made = Object.keys(s.surfaces);
    expect(made.length).toBeGreaterThan(0);
    // Every surface the compositor made has its place in the page, and nothing else stands in.
    for (const host of made) expect(held.places).toContain(host);
    // Each app's page is a DevTools page of its own, on its surface's host.
    const urls = await pages();
    for (const host of made.filter((h) => !s.surfaces[h]?.asleep))
      expect(urls.some((u) => u.startsWith(`desk-app-surface://${host}/`))).toBe(true);
    // The app host's messages went down to the apps and back up, with no frame between.
    const [down, up] = s.relayed;
    expect(down).toBeGreaterThan(0);
    expect(up).toBeGreaterThan(0);
  });

  it("draws the desk's parts whole above the windows, and its own app surfaces in their layers", async () => {
    await browser.waitUntil(async () => (await stats()).system.parts.includes("desk.agents"), {
      timeoutMsg: "the agent bar was never drawn as a part of the system layer",
    });
    const { system } = await stats();
    for (const part of ["desk.profiles", "desk.desktops", "desk.agents"])
      expect(system.parts).toContain(part);
    const palette = system.apps.find((p) => p.app === "desk.palette");
    expect(palette).toEqual({ app: "desk.palette", shown: false, layer: "overlay" });
  });

  it("puts the palette's overlay above every window and the desk's own surface: it paints there, takes the pointer, and a press beside its panel closes it", async () => {
    const win = onScreen(await deskNow()).find((w) => w.panes.some((p) => p.app));
    if (!win) throw new Error("no app window on screen");
    const at = { x: win.x + win.w / 2, y: win.y + win.h / 2 };
    const s = await stats();
    const palette = Object.entries(s.surfaces).find(([, x]) => x.app === "desk.palette")?.[0];
    if (!palette) throw new Error("the palette has no surface");
    expect(s.system.order).not.toContain("desk.palette");
    /** Whether the pointer at `point` reaches the palette's surface, the topmost under it. */
    const reaches = async (point: { x: number; y: number }) => {
      await feed([{ type: "pointerMoved", x: point.x, y: point.y }]);
      return (await inputState()).pointer.hearing[0] === palette;
    };
    expect(await reaches(at)).toBe(false);
    const dialogOpen = () =>
      browser.execute(() => document.querySelector("dialog[open], .scrim") !== null);
    // The talk line searches the desk (ADR 0732) but not under a dialog, where the palette's own
    // overlay opens instead: the New profile dialog, opened from the profiles' menu as a person
    // does, and the palette asked for as an app asks. The compositor draws the overlay over the
    // desk's page, which lies over every window.
    const press = (key: string) =>
      browser.execute(
        (k) => document.querySelector<HTMLElement>(`[data-key="${k}"]`)?.click(),
        key,
      );
    await press("mode-current");
    await press("menu-new");
    await browser.waitUntil(dialogOpen, { timeoutMsg: "the New profile dialog never opened" });
    await run("desk.palette.open");
    await browser.waitUntil(
      async () => {
        const order = (await stats()).system.order;
        return order.includes("desk") && order.indexOf("desk.palette") > order.indexOf("desk");
      },
      { timeoutMsg: "the palette's overlay was never drawn above the desk's system surface" },
    );
    // Made at the app's size while hidden, it paints once shown (a surface made at 1×1 never did).
    await browser.waitUntil(
      async () => ((await stats()).surfaces[palette]?.counts.paints ?? 0) > 0,
      {
        timeoutMsg: "the palette's surface never painted",
      },
    );
    await browser.waitUntil(() => reaches(at), {
      timeoutMsg: `the pointer over ${win.id} never reached the palette`,
    });
    // Its panel stands at the top middle: a press on its scrim at the left edge closes it.
    const beside = { x: 24, y: at.y };
    expect(await reaches(beside)).toBe(true);
    await feed([
      { type: "pointerButton", button: "left", pressed: true },
      { type: "pointerButton", button: "left", pressed: false },
    ]);
    await browser.waitUntil(async () => !(await stats()).system.order.includes("desk.palette"), {
      timeoutMsg: "a press beside its panel did not close the palette",
    });
    expect(await reaches({ x: at.x + 1, y: at.y })).toBe(false);
    // The dialog still has the keys: Escape closes it.
    await feed(keyPress("Escape", "Escape"));
    await browser.waitUntil(async () => !(await dialogOpen()), {
      timeoutMsg: "Escape did not close the New profile dialog",
    });
  });
});
