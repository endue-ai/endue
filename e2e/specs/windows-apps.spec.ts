// App windows (#82), the twin of packages/runtime/e2e/shell-apps.spec.ts on the CEF desk: two
// UI apps' windows (e2e.hello, whose Count lives in its frame and in desk:state, and
// endue.notes) through one window manager: slots, resize, drag, snap, fill, the drawer, turning an
// app off and on, showing a surface, the focus cycle and the live budget (ADR 0134). Windows are
// read through desk.windows.list; an app's own content (its Count) is read inside its frame, as
// the person reads it, never the window manager's chrome.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { $, browser, expect } from "@wdio/globals";
import { feed, shellCommand } from "../support/compositor";
import { inFrame, press, shellReady } from "../support/desk";
import { HOME_VAR } from "../support/driver";
import {
  chord,
  click,
  drag,
  gripAt,
  KEY,
  MOD,
  menuRowAt,
  TITLE_BAR,
  titleAt,
  toolAt,
} from "../support/gestures";
import { inWindowPage } from "../support/pages";
import { difference, settled } from "../support/pixels";
import {
  atRest,
  byId,
  call,
  clearDesk,
  closeShellWindows,
  deskNow,
  freshDesktop,
  inUse,
  onScreen,
  openWindow,
  partOf,
  putAway,
  rectOf,
  run,
  until,
  type Window,
  windowNow,
  windowUntil,
} from "../support/windows";

const HELLO = "e2e.hello";
const NOTES = "endue.notes";
const SCOPE = { permission: "app:manage" };

/** Hello's count, read in its frame. */
const count = () => inFrame(HELLO, () => $("[data-testid=count]").getText());
/** Press Count in Hello's frame `n` times. */
async function countUp(n: number): Promise<void> {
  for (let i = 0; i < n; i++) await inFrame(HELLO, () => press("button"));
}
/**
 * Show an app's surface (desk.display.show), in front, in use and at rest on its desktop. Asked
 * again until it is: an app still mounting after a relaunch answers "opening" first.
 */
async function show(app: string): Promise<Window> {
  await browser.waitUntil(
    async () => {
      await run("desk.display.show", { app });
      const w = byId(await deskNow(), app);
      return w?.focused === true && !w.hidden;
    },
    { timeout: 15_000, interval: 300, timeoutMsg: `${app} is not shown and in use` },
  );
  return atRest(app);
}

/** The surface the keys go to. */
const keysAt = async () =>
  (await shellCommand<{ focused: string | null }>("compositor_input_state")).focused;

/**
 * A window's frame, its top left under the title bar: in sight wherever its slot put it (the bars
 * float over its right part and the dock over its bottom), and away from the title bar the pointer
 * rests on after a drag.
 */
const leftOf = (w: Window) => ({ x: w.x, y: w.y + TITLE_BAR, w: 180, h: 180 });
/** The agent bar's right edge, 24 + 56 + 24 from the left (desk-wm's `SAFE.left`): it floats over windows. */
const BESIDE_BARS = 104;

describe("apps: app windows in the window manager (#82)", () => {
  before(async () => {
    await shellReady();
    await clearDesk([HELLO, NOTES]);
  });
  beforeEach(async () => {
    await freshDesktop();
  });
  afterEach(async () => {
    await closeShellWindows();
  });

  it("each app window opens in a slot of its own, one pane showing its app", async () => {
    const desk = await until(
      (d) => [HELLO, NOTES].every((id) => onScreen(d).some((w) => w.id === id)),
      "both app windows on the desktop",
    );
    const [hello, notes] = [byId(desk, HELLO), byId(desk, NOTES)];
    expect(hello).toMatchObject({ state: "normal" });
    expect(hello?.panes).toEqual([
      { id: "p1", view: `app:${HELLO}`, app: HELLO, title: "E2E Hello" },
    ]);
    expect(notes?.panes[0]).toMatchObject({ view: `app:${NOTES}`, app: NOTES });
    // Slots are one size, each its own place.
    expect({ w: hello?.w, h: hello?.h }).toEqual({ w: notes?.w, h: notes?.h });
    expect(rectOf(hello as Window)).not.toEqual(rectOf(notes as Window));
  });

  it("its title bar moves it and the resize grip resizes it; the frame keeps its state", async () => {
    const { y } = await show(HELLO);
    // Off the left bar, where its slot is (#1066): there is room to move it there.
    await run("desk.windows.move", { window: HELLO, x: BESIDE_BARS + 200, y });
    const win = await atRest(HELLO);
    await countUp(1);
    const kept = await count();
    const notes = await windowNow(NOTES);
    const { w } = (await deskNow()).screen;
    const before = await settled(w);
    // Moved left by its title bar, up to the agent bar.
    const dx = win.x - BESIDE_BARS;
    const from = titleAt(rectOf(win));
    await drag(from, { x: from.x - dx, y: from.y + 60 });
    const moved = await windowUntil(HELLO, (x) => x.x !== win.x, "moved");
    expect(rectOf(moved)).toEqual({ ...rectOf(win), x: win.x - dx, y: win.y + 60 });
    // Never loaded again: the same picture at its new place, the same count in its frame.
    const after = await settled(w);
    expect(difference(after, leftOf(moved), before, leftOf(win), { inset: 4 })).toBeLessThan(0.005);
    expect(await count()).toBe(kept);
    const grip = gripAt(rectOf(moved), "se");
    await drag(grip, { x: grip.x - 60, y: grip.y - 40 });
    const resized = await windowUntil(HELLO, (x) => x.w !== moved.w, "resized");
    expect(rectOf(resized)).toEqual({ ...rectOf(moved), w: moved.w - 60, h: moved.h - 40 });
    expect(await count()).toBe(kept);
    // The other window stayed where it was, at its size.
    expect(rectOf(await windowNow(NOTES))).toEqual(rectOf(notes));
  });

  it("dropped at the left edge it snaps to the left half; maximize fills the app and restores", async () => {
    const win = await show(HELLO);
    const desk = await deskNow();
    const from = titleAt(rectOf(win));
    await drag(from, { x: 10, y: from.y });
    const left = await windowUntil(HELLO, (w) => w.fill === "left", "the left half");
    expect(rectOf(left)).toEqual(partOf("left", desk.screen));
    await run("desk.display.maximize");
    const full = await windowUntil(HELLO, (w) => w.state === "filled", "filling the app");
    expect(rectOf(full)).toEqual({ x: 0, y: 0, w: desk.screen.w, h: desk.screen.h });
    await run("desk.display.maximize");
    const back = await windowUntil(HELLO, (w) => w.fill === "left", "back to the left half");
    expect(rectOf(back)).toEqual(partOf("left", desk.screen));
  });

  it("put in the drawer its window goes; shown again, the app is back with its state", async () => {
    await show(HELLO);
    await countUp(1);
    const kept = await count();
    await putAway(HELLO);
    const away = await until(
      (d) => d.windows.some((w) => w.id === HELLO && w.hidden === true),
      "Hello in the drawer",
    );
    expect(onScreen(away).some((w) => w.id === HELLO)).toBe(false);
    await show(HELLO);
    await browser.waitUntil(async () => (await count().catch(() => "")) === kept, {
      timeoutMsg: `Hello's count is not ${kept} again`,
    });
  });

  it("one click on the window menu's tool of a window not in use opens its menu, whose Pin pins it (#159)", async () => {
    // The window pinned is the one whose tools are in sight (a slot may reach past the right
    // edge); the other is in use, shown last. Pin is a row of the window menu (ADR 0255).
    const { w } = (await deskNow()).screen;
    // Side by side first: as they open, one lies over the other.
    await show(HELLO);
    await run("desk.windows.fill", { window: HELLO, fill: "left" });
    await run("desk.windows.fill", { window: NOTES, fill: "right" });
    await until((d) => {
      const [a, b] = [byId(d, HELLO), byId(d, NOTES)];
      return a !== undefined && b !== undefined && (a.x + a.w <= b.x || b.x + b.w <= a.x);
    }, "both windows side by side");
    const inSight = async (id: string) => toolAt(rectOf(await show(id)), "close").x < w - 12;
    const [away, other] = (await inSight(HELLO)) ? [HELLO, NOTES] : [NOTES, HELLO];
    const using = rectOf(await show(other));
    const tool = toolAt(rectOf(await windowNow(away)), "menu");
    const under =
      tool.x >= using.x &&
      tool.x < using.x + using.w &&
      tool.y >= using.y &&
      tool.y < using.y + using.h;
    expect({ tool, under }).toMatchObject({ under: false });
    expect(tool.x).toBeLessThan(w - 12);
    await click(tool);
    await click(await menuRowAt("pin"));
    await windowUntil(away, (x) => x.pinned === true, "pinned after one click");
    // It stays so: nothing that followed the press pressed the row again.
    await browser.pause(800);
    expect((await windowNow(away)).pinned).toBe(true);
    await click(toolAt(rectOf(await windowNow(away)), "menu"));
    await click(await menuRowAt("pin"));
    await windowUntil(away, (x) => !x.pinned, "unpinned again");
  });

  it("turned off its window goes and the other stays; turned on it comes back", async () => {
    const notes = await windowNow(NOTES);
    await call("app.setEnabled", { app: HELLO, enabled: false, scope: SCOPE });
    await until((d) => !d.windows.some((w) => w.id === HELLO), "Hello's window gone");
    expect(rectOf(await windowNow(NOTES))).toEqual(rectOf(notes));
    await call("app.setEnabled", { app: HELLO, enabled: true, scope: SCOPE });
    // Back where the desk keeps it (a desktop that placed it before, or its slot), and shown.
    await until((d) => d.windows.some((w) => w.id === HELLO && !w.hidden), "Hello's window back");
    await show(HELLO);
    await browser.waitUntil(
      async () =>
        (
          await inFrame(HELLO, () => $("[data-testid=bridge]").getText()).catch(() => "")
        ).startsWith("bridge: ok"),
      { timeoutMsg: "Hello's frame did not answer again" },
    );
  });

  it("an app that shows its surface comes in front with the focus, from the drawer too", async () => {
    const notes = await show(NOTES);
    await show(HELLO);
    const desk = await deskNow();
    expect(inUse(desk)?.id).toBe(HELLO);
    expect(byId(desk, HELLO)?.z ?? 0).toBeGreaterThan(byId(desk, NOTES)?.z ?? 0);
    expect(byId(desk, NOTES)?.focused).toBeUndefined();
    await putAway(HELLO);
    await until((d) => !onScreen(d).some((w) => w.id === HELLO), "Hello in the drawer");
    await show(HELLO);
    expect(rectOf(await windowNow(NOTES))).toEqual(rectOf(notes));
  });

  it("Control+Tab reaches an app window, which then says it is in use", async () => {
    await show(HELLO);
    const id = await openWindow();
    let desk = await deskNow();
    for (let step = 0; step < 6 && !inUse(desk)?.panes.some((p) => p.app); step++) {
      const was = await keysAt();
      await chord(KEY.control, KEY.tab);
      await browser.waitUntil(async () => (await keysAt()) !== was, {
        timeoutMsg: `Control+Tab leaves the keys with ${was}`,
      });
      desk = await deskNow();
    }
    const app = inUse(desk);
    expect([HELLO, NOTES]).toContain(app?.id);
    expect(byId(desk, id)?.focused).toBeUndefined();
  });

  it("past the live budget, the windows out of sight sleep, and one shown wakes with its state", async function () {
    this.timeout(180_000);
    // A profile with no window kept live out of sight (desk.surfaces.live 0), read at start.
    const home = process.env[HOME_VAR] ?? "";
    mkdirSync(join(home, ".desk/profiles"), { recursive: true });
    const profile = "name: E2E live 0\nsettings:\n  desk.surfaces.live: 0\n";
    writeFileSync(join(home, ".desk/profiles/e2e-live.yaml"), profile);
    await browser.reloadSession();
    await shellReady();
    await run("desk.profiles.switch", { id: "e2e-live" });
    await freshDesktop();
    // The switch put the windows it places nowhere in the drawer: both come back, then a window
    // filling the app hides them, and their frames go to sleep.
    await show(NOTES);
    await show(HELLO);
    await countUp(2);
    const kept = await count();
    const id = await openWindow();
    await run("desk.display.maximize");
    await windowUntil(id, (w) => w.state === "filled", "filling the app");
    const asleep = (d: Awaited<ReturnType<typeof deskNow>>, app: string) =>
      byId(d, app)?.panes[0]?.asleep === true;
    await until((d) => asleep(d, HELLO) && asleep(d, NOTES), "both app windows asleep", 20_000);
    // Shown, Hello wakes in front and its count comes back from desk:state.
    await show(HELLO);
    await until((d) => !asleep(d, HELLO), "Hello awake");
    await browser.waitUntil(async () => (await count().catch(() => "")) === kept, {
      timeoutMsg: `Hello's count is not ${kept} after it woke`,
    });
  });
  it("a tab dragged out keeps its app instance and Mod+N opens a fresh one", async () => {
    await show(HELLO);
    await run("desk.display.new-tab");
    const second = `app:${HELLO}@2`;
    const third = `${HELLO}@3`;
    const placed = await windowUntil(HELLO, (w) => w.panes.length === 2, "both tabs");
    const grab = await browser.waitUntil(
      async () => {
        const local = await inWindowPage(HELLO, () =>
          browser.execute(() => {
            const tab = document.querySelector('.tab[data-tab="p2"] .tab-name');
            const r = tab?.getBoundingClientRect();
            return r && r.width && r.height ? [r.x + r.width / 2, r.y + r.height / 2] : null;
          }),
        );
        if (!local) return false;
        const [x = 0, y = 0] = local;
        return { x: Math.round(placed.x + x), y: Math.round(placed.y + y) };
      },
      { timeoutMsg: "the second tab must be painted and exposed to input" },
    );
    const { x, y } = grab;
    await feed([
      { type: "pointerMoved", x, y },
      { type: "pointerButton", button: "left", pressed: true },
    ]);
    await feed([{ type: "pointerMoved", x, y: y + 110 }]);
    await feed([{ type: "pointerButton", button: "left", pressed: false }]);

    const split = await until(
      (d) => inUse(d)?.panes[0]?.view === second && inUse(d)?.id !== HELLO,
      "the detached tab in use",
    );
    const id = inUse(split)?.id;
    if (!id) throw new Error("The detached tab has no window");
    expect(byId(split, HELLO)?.panes.map((p) => p.app)).toEqual([HELLO]);
    await chord(MOD, "n");
    await until((d) => inUse(d)?.panes[0]?.view === `app:${third}`, "a new Hello window in use");
    expect((await windowNow(id)).panes.map((p) => p.view)).toEqual([second]);

    await run("desk.windows.close", { window: third });
    await run("desk.windows.close", { window: id });
  });
});
