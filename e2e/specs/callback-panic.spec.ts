// A method CEF calls that panics costs its own page only (#915, ADR 0429). The page's browser
// closes, and the window recovers as it does when its renderer dies (#44): it loads again by itself,
// and after a second time within a minute it stays stopped, saying so, until it is reloaded. Every
// other page stays the one it was and goes on painting, in the same process. The development command
// `compositor_panic { surface, method }` makes the next such call for a surface's browser panic. The
// third panic of one method within ten seconds ends the process, so this file makes two.
import { browser, expect } from "@wdio/globals";
import { feed, inSurface, shellCommand } from "../support/compositor";
import { shellReady } from "../support/desk";
import { byId, clearDesk, deskNow, run, until } from "../support/windows";

/** The app whose page fails, and the one beside it. */
const FAILS = "e2e.hello";
const FAILS_HOST = "main.e2e-hello";
const STAYS = "endue.notes";
const STAYS_HOST = "main.endue-notes";
const LIVE = "Live { hidden: false }";

interface Page {
  state: string;
  loads?: number | null;
  counts: { paints: number } | null;
  texture: number[] | null;
}
interface Stats {
  browsers: number;
  surfaces: Record<string, Page>;
  pages: Record<string, Page>;
}

const stats = () => shellCommand<Stats>("compositor_stats");
const responsiveness = async () => byId(await deskNow(), FAILS)?.panes[0]?.responsiveness;
const keptBy = (host: string) => inSurface<string | null>(host, "globalThis.__kept ?? null");

/** Every page but the one that fails: whether it loaded again, slept or died. */
const others = (s: Stats) =>
  Object.entries({ ...s.surfaces, ...s.pages })
    .filter(([surface]) => surface !== FAILS_HOST)
    .map(([surface, { loads, state }]) => `${surface} ${loads} ${state}`)
    .sort();

/** Make the failing app's next title change panic, and change its title once this was answered. */
async function panic(): Promise<void> {
  const method = "SurfaceDisplay::on_title_change";
  await shellCommand("compositor_panic", { surface: FAILS_HOST, method });
  await inSurface(FAILS_HOST, "void setTimeout(() => { document.title = 'It panics'; }, 200)");
}

/** The failing app's window shows a page that is not the one marked before. */
async function loadedAgain(): Promise<void> {
  await browser.waitUntil(
    async () => {
      if ((await stats()).surfaces[FAILS_HOST]?.state !== LIVE) return false;
      return (await keptBy(FAILS_HOST).catch(() => "no page")) === null;
    },
    { timeout: 20_000, timeoutMsg: "the window did not load again" },
  );
}

let width = 0;

/** A page that changes is painted. */
async function paints(host: string): Promise<void> {
  const count = async () => (await stats()).surfaces[host]?.counts?.paints ?? 0;
  const was = await count();
  width += 1;
  await inSurface(host, `void (document.body.style.outline = "${width}px solid rgb(1, 2, 3)")`);
  await browser.waitUntil(async () => (await count()) > was, {
    timeoutMsg: `${host} painted nothing`,
  });
}

/** The desk's page and the other app's are the ones marked before, so the process is too. */
async function nothingElseChanged(since: Stats): Promise<void> {
  // The failed page's browser may still be closing.
  await browser.waitUntil(async () => (await stats()).browsers === since.browsers, {
    timeoutMsg: "the desk has another number of browsers than before",
  });
  expect(others(await stats())).toEqual(others(since));
  const desk = await browser.execute(() => (window as unknown as { __kept?: string }).__kept);
  expect(desk).toBe("desk");
  expect(await keptBy(STAYS_HOST)).toBe("stays");
}

describe("callback panic: a panic in a method CEF calls costs its page only (#915)", () => {
  let start: Stats;

  before(async function () {
    await shellReady();
    await clearDesk([FAILS, STAYS]);
    await feed([{ type: "windowFocused", focused: true }]);
    if ((await browser.execute(() => document.visibilityState)) !== "visible") this.skip();
    await browser.waitUntil(
      async () => {
        const { surfaces } = await stats();
        const shown = [FAILS_HOST, STAYS_HOST].map((host) => surfaces[host]);
        return shown.every((page) => page?.state === LIVE && page.texture);
      },
      { timeout: 20_000, timeoutMsg: "the two apps did not paint" },
    );
    await browser.execute(() => {
      (window as unknown as { __kept: string }).__kept = "desk";
    });
    await inSurface(STAYS_HOST, "(globalThis.__kept = 'stays')");
    start = await stats();
  });

  beforeEach(async () => {
    await inSurface(FAILS_HOST, "(globalThis.__kept = 'fails')");
  });

  it("its window loads again by itself", async () => {
    await panic();
    await loadedAgain();
    await paints(FAILS_HOST);
    await paints(STAYS_HOST);
    await nothingElseChanged(start);
  });

  it("a second time within a minute, it stays stopped until it is reloaded", async () => {
    await panic();
    await until(
      (d) => byId(d, FAILS)?.panes[0]?.responsiveness === "stopped",
      `${FAILS} is not shown as stopped`,
      20_000,
    );
    expect((await stats()).surfaces[FAILS_HOST]?.state).toMatch(/^Asleep /);
    await paints(STAYS_HOST);
    expect(await responsiveness()).toBe("stopped");

    await run("desk.frames.reload", { app: FAILS });
    await loadedAgain();
    await paints(FAILS_HOST);
    expect(await responsiveness()).toBeUndefined();
    await nothingElseChanged(start);
  });
});
