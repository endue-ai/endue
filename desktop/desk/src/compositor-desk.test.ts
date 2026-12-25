// @vitest-environment jsdom
// The page's report (#81, ADR 0151, ADR 0160): each app surface's document, load count and state
// with what its window says without a live page, read from the runtime's surface pages (never a
// frame in this page), the places of its own system layer's app surfaces and its parts, and the
// titles of the shell's own views; desk-wm holds the desk itself (#83), and the live set it sends
// back is the seam's (compositor-wm.test.ts). A surface moved in the page is the same surface; one
// released is not named.
import type { Language } from "@endue-ai/bridge";
import { appIconsFrom, iconPath, type RemoteSurface } from "@endue-ai/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cardOf, type DeskReport, lightRuns, startCompositorDesk } from "./compositor-desk";
import { words } from "./words";

const HOST = "main.endue-notes";
const NOTES = `desk-app-surface://${HOST}/endue.notes/ui/index.html?v=1`;

/** The runtime's parts the reporter reads, played by the test. */
function runtime(adopted: string[]) {
  const asleep = new Set<string>();
  const states = new Map<string, "late" | "stopped">();
  // What desk-wm published last: one launcher window on the desktop in front.
  const launcher = { id: "window-1", panes: { id: "p1", kind: "view", view: "launcher" } };
  let state = {
    lang: "en" as Language,
    adopted: adopted.map((id, slot) => ({ id, title: id, slot })),
    drawer: [],
    wm: { here: "1", windows: { "1": [launcher] }, front: [{ id: "window-1" }] },
    erisWindows: [] as { id: string; glow: number }[],
    agentWindows: [] as { id: string; glow: number }[],
    sweep: { mode: "select", selected: [] as string[], floats: [] as string[], context: null },
  };
  // The store's watch: told once what it selects is another (`shell/state.ts`).
  const watching = new Set<() => void>();
  const desk = {
    store: {
      get: () => state,
      set: (s: Partial<typeof state>) => {
        state = { ...state, ...s };
        for (const told of watching) told();
      },
      watch: (select: (s: typeof state) => unknown, told: () => void) => {
        let seen = JSON.stringify(select(state));
        const hear = () => {
          const now = JSON.stringify(select(state));
          if (now === seen) return;
          seen = now;
          told();
        };
        watching.add(hear);
        return () => watching.delete(hear);
      },
    },
    runtime: {
      frames: { state: (id: string) => states.get(id), asleep: (id: string) => asleep.has(id) },
      settings: { get: (key: string, fallback: unknown) => (key.endsWith("live") ? 4 : fallback) },
    },
  };
  const release = () => desk.store.set({ adopted: [] });
  /** Eris turns to these windows, or away from them all (`eris/visiting.ts`). */
  const lit = (erisWindows: typeof state.erisWindows) => desk.store.set({ erisWindows });
  /** The agents at work use these windows (`shell/agent-glow.ts`). */
  const used = (agentWindows: typeof state.agentWindows) => desk.store.set({ agentWindows });
  /** A sweep picks these windows, or lets them all go (`sweep/Sweep.ts`). */
  const pick = (selected: string[]) => desk.store.set({ sweep: { ...state.sweep, selected } });
  /** The desk speaks another language: its settings are read, or the person chose one. */
  const speak = (lang: Language) => desk.store.set({ lang });
  return { desk: desk as never, asleep, states, release, lit, used, pick, speak, watching };
}

/** The runtime's surface pages, played by the test: each surface's place in its section. */
function pages() {
  const surfaces: RemoteSurface[] = [];
  return {
    list: () => surfaces,
    /** An app's section with its place, in a shell window unless it is the page's own. */
    add(id: string, src = NOTES, windowed = true, className = "desk-surface"): RemoteSurface {
      const section = document.createElement("section");
      section.className = className;
      section.dataset.surface = id;
      const view = document.createElement("div");
      view.className = "desk-surface-frame";
      section.append(view);
      const window_ = document.createElement("section");
      window_.className = "surface";
      window_.append(section);
      document.body.append(windowed ? window_ : section);
      const host = /^desk-app-surface:\/\/([^/]+)/.exec(src)?.[1] ?? "";
      const surface = { id, host, src, loads: 1, view, away: false };
      surfaces.push(surface);
      return surface;
    },
  };
}

function frames() {
  const callbacks: FrameRequestCallback[] = [];
  const win = window as Window & typeof globalThis;
  win.requestAnimationFrame = (cb) => callbacks.push(cb);
  win.cancelAnimationFrame = () => {};
  return { win, tick: () => callbacks.shift()?.(0), pending: () => callbacks.length };
}

describe("the desk the page publishes", () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.documentElement.classList.remove("desk-compositor");
  });

  it("sends the runtime's desk and its surfaces once, again only when they change", () => {
    const { win, tick } = frames();
    const r = runtime(["endue.notes"]);
    const p = pages();
    const notes = p.add("endue.notes");
    const reports: DeskReport[] = [];
    const stop = startCompositorDesk(win, r.desk, p, (report) => reports.push(report));
    expect(document.documentElement.classList.contains("desk-compositor")).toBe(true);
    tick();
    tick();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      seq: 1,
      titles: { launcher: "New surface" },
      frames: [{ app: "endue.notes", host: HOST, src: NOTES, loads: 1, state: "live" }],
      budget: { live: 4, afterMs: 300_000 },
    });
    expect(document.querySelector("iframe"), "no frame stands in for it").toBeNull();
    // Its page loaded again (a new revision): the same surface, one load more.
    notes.loads = 2;
    tick();
    expect(reports[1]?.frames[0]).toMatchObject({ host: HOST, loads: 2 });
    // Put to sleep: its place is away, its placeholder says what it is.
    r.asleep.add("endue.notes");
    const section = notes.view.parentElement as HTMLElement;
    notes.view.remove();
    notes.away = true;
    const stand = document.createElement("div");
    stand.className = "desk-surface-placeholder";
    stand.innerHTML = "<p>Notes</p><p>Unloaded while out of sight.</p>";
    section.append(stand);
    tick();
    expect(reports[2]?.frames[0]).toMatchObject({
      state: "asleep",
      src: NOTES,
      card: { title: "Notes", line: "Unloaded while out of sight.", actions: [] },
    });
    // Released by the runtime, its section closed with its page: no longer named.
    r.release();
    p.list().splice(0);
    tick();
    expect(reports[3]?.frames).toEqual([]);
    stop();
    expect(document.documentElement.classList.contains("desk-compositor")).toBe(false);
  });

  it("words what the compositor draws itself in the desk's language, a later one too", () => {
    const { win, tick, pending } = frames();
    const r = runtime([]);
    // The page starts in the OS's language: desk.language is read a moment later.
    r.speak("ko");
    const reports: DeskReport[] = [];
    const stop = startCompositorDesk(win, r.desk, pages(), (report) => reports.push(report));
    tick();
    const said = () => {
      const { loading, crashed, map, spread } = reports.at(-1)?.copy ?? {};
      return [loading, crashed, map?.label, spread?.label];
    };
    expect(said()).toEqual([
      "불러오는 중…",
      "멈춰서 다시 불러오는 중입니다.",
      "캔버스 지도",
      "펼쳐 본 창",
    ]);
    // At rest, no frame is asked for: the change of language alone starts the page looking again.
    while (pending()) tick();
    r.speak("en");
    expect(pending()).toBe(1);
    tick();
    expect(said()).toEqual([
      "Loading…",
      "It stopped working and is loading again.",
      "Canvas map",
      "Spread windows",
    ]);
    const sent = reports.length;
    r.speak("en");
    while (pending()) tick();
    expect(reports, "the same language says nothing new").toHaveLength(sent);
    for (const lang of ["ja", "zh", "fr", "de"] as const) {
      r.speak(lang);
      tick();
      expect(said()[0], lang).toBe(words(lang, "desk.compositor.loading"));
    }
    expect(new Set(reports.map((r) => r.copy.loading)).size, "six languages, six words").toBe(6);
    stop();
  });

  it("names each view's icon and the width the person gave the map (ADR 0273)", () => {
    const { win, tick } = frames();
    const r = runtime(["endue.terminal"]);
    // The apps as the desk lists them: the terminal names its icon in its manifest.
    appIconsFrom(() => [
      { id: "endue.terminal", manifest: { id: "endue.terminal", icon: "terminal" } } as never,
    ]);
    const store = (r.desk as { store: { set(s: object): void; get(): { wm: object } } }).store;
    const terminal = { id: "endue.terminal", app: "endue.terminal", panes: null };
    const launcher = { id: "window-1", panes: { id: "p1", kind: "view", view: "launcher" } };
    const windows = { "1": [terminal, launcher] };
    const front = [{ id: "endue.terminal" }, { id: "window-1" }];
    store.set({ mapFolded: false, mapWidth: null, wm: { here: "1", windows, front } });
    const reports: DeskReport[] = [];
    const stop = startCompositorDesk(win, r.desk, pages(), (report) => reports.push(report));
    tick();
    expect(reports[0]?.icons).toEqual({
      "app:endue.terminal": iconPath("terminal"),
      launcher: iconPath("plus"),
    });
    expect(reports[0]?.map).toEqual({ folded: false });
    store.set({ mapWidth: 288 });
    tick();
    expect(reports[1]?.map).toEqual({ folded: false, width: 288 });
    stop();
    appIconsFrom(() => []);
  });

  it("stops looking every frame once the desk is still, and a change or the compositor's word starts it again", async () => {
    const { win, tick, pending } = frames();
    const r = runtime(["endue.notes"]);
    const p = pages();
    const notes = p.add("endue.notes");
    const reports: DeskReport[] = [];
    const desk = startCompositorDesk(win, r.desk, p, (report) => reports.push(report));
    for (let i = 0; i < 40; i++) tick();
    expect(reports).toHaveLength(1);
    expect(pending(), "no frame asked for while nothing changes").toBe(0);
    document.body.append(document.createElement("aside"));
    await Promise.resolve();
    expect(pending(), "a change to the page: looking again").toBe(1);
    for (let i = 0; i < 40; i++) tick();
    expect(pending()).toBe(0);
    notes.loads = 2;
    desk.wake();
    tick();
    expect(reports.at(-1)?.frames[0]).toMatchObject({ loads: 2 });
    desk();
  });

  it("looks at few frames after a change to the page that the report shows nothing of", async () => {
    const { win, tick, pending } = frames();
    const p = pages();
    const stop = startCompositorDesk(win, runtime([]).desk, p, () => {});
    for (let i = 0; i < 40; i++) tick();
    const looks = vi.spyOn(p, "list");
    document.body.append(document.createElement("aside"));
    await Promise.resolve();
    for (let i = 0; i < 40; i++) tick();
    expect(looks).toHaveBeenCalledTimes(3);
    expect(pending()).toBe(0);
    stop();
  });

  it("follows a part a transition moves to where it ends, and waits on no animation without an end", async () => {
    const { win, tick, pending } = frames();
    const rail = document.createElement("aside");
    rail.className = "rail";
    let x = 100;
    rail.getBoundingClientRect = () => new DOMRect(x, 0, 80, 40);
    document.body.append(rail);
    const animation = (endTime: number | { value: number; unit: string }) => ({
      playState: "running",
      effect: { getComputedTiming: () => ({ endTime }) },
    });
    const turning = animation(Number.POSITIVE_INFINITY);
    // The line under a dialog's head runs with its scroll, and ends at a part of it.
    const scrolled = animation({ value: 100, unit: "percent" });
    let running = [turning, scrolled];
    Object.assign(document, { getAnimations: () => running });
    const reports: DeskReport[] = [];
    const { desk } = runtime([]);
    const stop = startCompositorDesk(win, desk, pages(), (report) => reports.push(report));
    const at = () => reports.at(-1)?.parts.find((part) => part.id === "desk.rail")?.x;
    for (let i = 0; i < 40; i++) tick();
    expect(at()).toBe(100);
    expect(pending(), "an endless animation is no reason to look").toBe(0);
    // The rail slides out after a delay: one change to the page, then only its transition.
    rail.classList.add("is-out");
    running = [turning, scrolled, animation(400)];
    await Promise.resolve();
    for (let i = 0; i < 20; i++) tick();
    expect(reports).toHaveLength(1);
    x = 196;
    running = [turning, scrolled];
    tick();
    expect(at()).toBe(196);
    for (let i = 0; i < 40; i++) tick();
    expect(pending()).toBe(0);
    stop();
    Reflect.deleteProperty(document, "getAnimations");
  });

  it("names the windows Eris is at with how brightly each glows, and looks again as that changes", () => {
    const { win, tick, pending } = frames();
    const r = runtime([]);
    const reports: DeskReport[] = [];
    const stop = startCompositorDesk(win, r.desk, pages(), (report) => reports.push(report));
    for (let i = 0; i < 40; i++) tick();
    expect(reports[0]?.lit).toEqual([]);
    expect(pending(), "the desk is still").toBe(0);
    // A glow changes nothing in the page: the store's word starts the look.
    r.lit([
      { id: "endue.mail", glow: 0.6 },
      { id: "window-1", glow: 1 },
    ]);
    expect(pending()).toBe(1);
    tick();
    expect(reports.at(-1)?.lit).toEqual([
      { window: "endue.mail", level: 0.6 },
      { window: "window-1", level: 1 },
    ]);
    r.lit([]);
    tick();
    expect(reports.at(-1)?.lit).toEqual([]);
    stop();
    expect(r.watching.size, "stopped, it no longer listens").toBe(0);
  });

  it("names the windows an agent at work uses as an agent's, and a window she is at too as hers (ADR 0775)", () => {
    const { win, tick, pending } = frames();
    const r = runtime([]);
    const reports: DeskReport[] = [];
    const stop = startCompositorDesk(win, r.desk, pages(), (report) => reports.push(report));
    for (let i = 0; i < 40; i++) tick();
    r.used([
      { id: "local:codex", glow: 0.6 },
      { id: "endue.mail", glow: 0.6 },
    ]);
    expect(pending(), "the agents' glow starts the look too").toBe(1);
    tick();
    expect(reports.at(-1)?.lit).toEqual([
      { window: "local:codex", level: 0.6, by: "agent" },
      { window: "endue.mail", level: 0.6, by: "agent" },
    ]);
    r.lit([{ id: "endue.mail", glow: 1 }]);
    tick();
    expect(reports.at(-1)?.lit).toEqual([
      { window: "endue.mail", level: 1 },
      { window: "local:codex", level: 0.6, by: "agent" },
    ]);
    stop();
  });

  it("names the windows a sweep picked on the desktop in front, and looks again as the selection changes (ADR 0565)", () => {
    const { win, tick, pending } = frames();
    const r = runtime([]);
    const reports: DeskReport[] = [];
    const stop = startCompositorDesk(win, r.desk, pages(), (report) => reports.push(report));
    for (let i = 0; i < 40; i++) tick();
    expect(reports[0]?.picked, "nothing picked: none named").toBeUndefined();
    expect(pending(), "the desk is still").toBe(0);
    // The compositor rings them where it draws them: the store's word starts the look. A window no
    // longer on the desktop in front is not named.
    r.pick(["window-1", "window-gone"]);
    expect(pending()).toBe(1);
    tick();
    expect(reports.at(-1)?.picked).toEqual(["window-1"]);
    r.pick([]);
    tick();
    expect(reports.at(-1)?.picked).toBeUndefined();
    stop();
  });

  it("lets the light run round a rim she uses only at rich, with motion, while the screen is not shared (ADR 0760)", () => {
    let reduced = false;
    let intensity: string | undefined;
    let hud = true;
    const sharing = new Set<() => void>();
    const desk = {
      runtime: {
        theme: () => ({ reducedMotion: reduced }),
        settings: {
          get: (key: string) => (key === "desk.eris.threads.intensity" ? intensity : undefined),
        },
      },
      attention: {
        now: () => ({ hud }),
        watch: (told: () => void) => {
          sharing.add(told);
          return () => sharing.delete(told);
        },
      },
    };
    const runs = () => lightRuns(desk as never);
    expect(runs()).toBe(true);
    intensity = "calm";
    expect(runs(), "calm: a glow at most half, no light (ADR 0767)").toBe(false);
    intensity = "rich";
    reduced = true;
    expect(runs(), "reduced motion moves nothing").toBe(false);
    reduced = false;
    hud = false;
    expect(runs(), "her marks are hidden while the screen is shared (ADR 0632)").toBe(false);
    hud = true;
    // The report says so, and sharing starting or ending makes the page look again.
    const { win, tick, pending } = frames();
    const r = runtime([]);
    const reports: DeskReport[] = [];
    const both = {
      ...(r.desk as object),
      ...desk,
      runtime: { ...(r.desk as { runtime: object }).runtime, ...desk.runtime },
    };
    const stop = startCompositorDesk(win, both as never, pages(), (report) => reports.push(report));
    for (let i = 0; i < 40; i++) tick();
    expect(reports.at(-1)?.light).toBe(true);
    expect(pending(), "the desk is still").toBe(0);
    hud = false;
    for (const told of sharing) told();
    expect(pending()).toBe(1);
    tick();
    expect(reports.at(-1)?.light, "absent: none runs").toBeUndefined();
    stop();
    expect(sharing.size, "stopped, it no longer listens").toBe(0);
  });

  it("places a surface of its own system layer where the page lays it out, in its layer", () => {
    const { win, tick } = frames();
    const r = runtime([]);
    const p = pages();
    const first = "desk-app-surface://main.endue-onboarding/endue.onboarding/ui/index.html?v=1";
    const overlay = p.add("endue.onboarding", first, false, "desk-surface desk-surface--overlay");
    const dock = "desk-app-surface://main.endue-dock/endue.dock/ui/index.html?v=1";
    p.add("endue.dock", dock, false, "desk-surface desk-surface--edge");
    const reports: DeskReport[] = [];
    const stop = startCompositorDesk(win, r.desk, p, (report) => reports.push(report));
    tick();
    expect(reports[0]?.frames).toMatchObject([
      {
        app: "endue.onboarding",
        host: "main.endue-onboarding",
        place: { shown: true, layer: "overlay" },
      },
      { app: "endue.dock", host: "main.endue-dock", place: { shown: true, layer: "edge" } },
    ]);
    (overlay.view.parentElement as HTMLElement).hidden = true;
    tick();
    expect(reports[1]?.frames[0]?.place?.shown).toBe(false);
    stop();
  });

  it("stacks its overlays as it raises them: one shown later is drawn above", () => {
    const { win, tick } = frames();
    const r = runtime([]);
    const p = pages();
    const overlay = (id: string) =>
      p.add(id, `desk-app-surface://main.${id.replace(".", "-")}/`, false, "desk-surface--overlay");
    const [palette, question] = [overlay("desk.palette"), overlay("endue.permissions")];
    (question.view.parentElement as HTMLElement).style.zIndex = "11";
    (palette.view.parentElement as HTMLElement).style.zIndex = "12";
    const reports: DeskReport[] = [];
    const stop = startCompositorDesk(win, r.desk, p, (report) => reports.push(report));
    tick();
    const zs = reports[0]?.frames.map((f) => [f.app, f.place?.z]);
    expect(zs).toEqual([
      ["desk.palette", 12],
      ["endue.permissions", 11],
    ]);
    stop();
  });

  it("reads Not responding with its actions, and nothing for a live frame", () => {
    const section = pages().add("e2e.hello").view.parentElement as HTMLElement;
    expect(cardOf(section, "live")).toBeUndefined();
    const asking = document.createElement("div");
    asking.className = "desk-not-responding";
    asking.innerHTML = "<p>Not responding</p><p>Hello has not answered.</p>";
    for (const label of ["Wait", "Stop"]) {
      const button = document.createElement("button");
      button.textContent = label;
      asking.append(button);
    }
    section.append(asking);
    expect(cardOf(section, "late")).toEqual({
      title: "Not responding",
      line: "Hello has not answered.",
      actions: ["Wait", "Stop"],
    });
  });
});

describe("the canvas map while a window fills the app (ADR 0221)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
    document.documentElement.classList.remove("desk-compositor");
  });

  it("goes with the strip under it: how far the strip has slid, and away once it is out", () => {
    const { win, tick } = frames();
    const r = runtime([]);
    const reports: DeskReport[] = [];
    const rail = document.createElement("aside");
    rail.className = "rail";
    const strip = document.createElement("div");
    strip.className = "map-strip";
    document.body.append(rail, strip);
    // Each slides by its own box: the map's strip further than the rail.
    let styles = new Map<Element, { translate: string; visibility: string }>();
    const rest = { translate: "none", visibility: "visible" };
    vi.spyOn(win, "getComputedStyle").mockImplementation(
      (el) => (styles.get(el) ?? rest) as CSSStyleDeclaration,
    );
    const stop = startCompositorDesk(win, r.desk, pages(), (report) => reports.push(report));
    tick();
    // A strip that goes nowhere: the map is the session's alone.
    const gone = () => {
      const { shift, away } = reports.at(-1)?.map ?? {};
      return [shift, away];
    };
    expect(gone()).toEqual([undefined, undefined]);
    for (const el of [rail, strip]) {
      el.dataset.away = "right";
      el.classList.add("is-out");
    }
    styles = new Map([
      [rail, { translate: "37.6px", visibility: "visible" }],
      [strip, { translate: "120.4px", visibility: "visible" }],
    ]);
    tick();
    expect(gone()).toEqual([120, undefined]);
    styles = new Map([
      [rail, { translate: "96px", visibility: "hidden" }],
      [strip, { translate: "242px", visibility: "hidden" }],
    ]);
    tick();
    expect(gone()).toEqual([242, true]);
    // Back in sight and at rest.
    for (const el of [rail, strip]) el.classList.remove("is-out");
    styles = new Map();
    tick();
    expect(gone()).toEqual([undefined, undefined]);
    stop();
  });

  it("goes with the right rail where the page has no strip of its own", () => {
    const { win, tick } = frames();
    const r = runtime([]);
    const reports: DeskReport[] = [];
    const rail = document.createElement("aside");
    rail.className = "rail";
    rail.dataset.away = "right";
    rail.classList.add("is-out");
    // An app holds the dock's role: the shell's strip is there, yielded, and not drawn.
    const strip = document.createElement("div");
    strip.className = "map-strip";
    strip.toggleAttribute("data-role-yielded", true);
    document.body.append(rail, strip);
    vi.spyOn(win, "getComputedStyle").mockImplementation(
      () => ({ translate: "96px", visibility: "hidden" }) as CSSStyleDeclaration,
    );
    const stop = startCompositorDesk(win, r.desk, pages(), (report) => reports.push(report));
    tick();
    const { shift, away } = reports.at(-1)?.map ?? {};
    expect([shift, away]).toEqual([96, true]);
    stop();
  });
});
