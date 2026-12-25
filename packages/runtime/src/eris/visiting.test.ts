// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import { Settings } from "../settings";
import type { ShellCtx } from "../shell/context";
import { Store, sampleState } from "../shell/state";
import { Ticker } from "../shell/ticker";
import { THREADS_INTENSITY, THREADS_SETTINGS } from "./threads-settings";
import {
  AGENT_VISITING,
  GLOW_IN_MS,
  GLOW_OUT_MS,
  mountVisiting,
  QUIET,
  USE,
  VISITING,
  visitingOf,
  windowInUse,
} from "./visiting";

/** A glow softer than a window in use, as another reason to light it would ask for. */
const SOFT = 0.6;

describe("the windows Eris is at", () => {
  let clock: ManualClock;
  let store: Store;
  let reduced = false;
  let section: HTMLElement;
  const ctx = () => ({ store, ticker: new Ticker(clock), reduced: () => reduced });
  /** Let the promises of a finished fade run. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const glows = () => store.get().erisWindows;

  beforeEach(() => {
    clock = new ManualClock();
    store = new Store(sampleState("en", 0));
    reduced = false;
    section = document.createElement("section");
    section.className = "surface";
    section.dataset.surface = "endue.mail";
    document.body.append(section);
  });

  afterEach(() => section.remove());

  it("a window she uses comes up in tenths, stays lit, and goes dark once she leaves it", async () => {
    const visiting = mountVisiting(ctx());
    const leave = visiting.enter("endue.mail");
    expect(glows(), "dark as she turns to it").toEqual([]);
    const seen: number[] = [];
    const off = store.watch(
      (s) => s.erisWindows,
      (w) => seen.push(w[0]?.glow ?? 0),
    );
    for (let at = 0; at < GLOW_IN_MS; at += 16) clock.advance(16);
    await settle();
    expect(glows()).toEqual([{ id: "endue.mail", glow: USE }]);
    // A fade is a few reports, never one a frame: each a tenth, and each brighter than the last.
    expect(seen.length).toBeLessThanOrEqual(10);
    expect(seen.every((g) => Math.round(g * 10) === g * 10)).toBe(true);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
    clock.advance(1000);
    expect(glows(), "lit as long as she is at it").toEqual([{ id: "endue.mail", glow: 1 }]);

    leave();
    clock.advance(GLOW_OUT_MS / 2);
    const half = glows()[0]?.glow ?? 0;
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);
    clock.advance(GLOW_OUT_MS);
    await settle();
    expect(glows()).toEqual([]);
    off();
  });

  it("lit for two reasons at once, a window takes the brightest, and falls back to the other", async () => {
    const visiting = mountVisiting(ctx());
    const soft = visiting.enter("endue.mail", SOFT);
    clock.advance(GLOW_IN_MS);
    clock.advance(16);
    expect(glows()).toEqual([{ id: "endue.mail", glow: SOFT }]);
    const use = visiting.enter("endue.mail", USE);
    clock.advance(GLOW_IN_MS);
    clock.advance(16);
    expect(glows()).toEqual([{ id: "endue.mail", glow: USE }]);
    use();
    clock.advance(GLOW_OUT_MS);
    clock.advance(16);
    await settle();
    expect(glows(), "the other reason still holds").toEqual([{ id: "endue.mail", glow: SOFT }]);
    soft();
    soft();
    clock.advance(GLOW_OUT_MS);
    clock.advance(16);
    await settle();
    expect(glows()).toEqual([]);
  });

  it("lights several windows at once, each on its own", async () => {
    const visiting = mountVisiting(ctx());
    const mail = visiting.enter("endue.mail");
    visiting.enter("endue.notes", SOFT);
    clock.advance(GLOW_IN_MS);
    clock.advance(16);
    expect(glows()).toEqual([
      { id: "endue.mail", glow: USE },
      { id: "endue.notes", glow: SOFT },
    ]);
    mail();
    clock.advance(GLOW_OUT_MS);
    clock.advance(16);
    await settle();
    expect(glows()).toEqual([{ id: "endue.notes", glow: SOFT }]);
  });

  it("marks the window's section with how brightly it glows, and clears it after", async () => {
    const visiting = mountVisiting(ctx());
    const leave = visiting.enter("endue.mail", SOFT);
    clock.advance(GLOW_IN_MS);
    clock.advance(16);
    expect(section.classList.contains(VISITING)).toBe(true);
    expect(section.style.getPropertyValue("--eris-glow")).toBe(String(SOFT));
    leave();
    clock.advance(GLOW_OUT_MS);
    clock.advance(16);
    await settle();
    expect(section.classList.contains(VISITING)).toBe(false);
    expect(section.style.getPropertyValue("--eris-glow")).toBe("");
  });

  it("keeps the windows the agents use in an account of their own, marked as theirs (ADR 0775)", async () => {
    reduced = true;
    const agents = visitingOf(ctx(), "agent");
    expect(visitingOf(ctx(), "agent")).toBe(agents);
    expect(visitingOf(ctx())).not.toBe(agents);
    const leave = agents.enter("endue.mail", SOFT);
    expect(store.get().agentWindows).toEqual([{ id: "endue.mail", glow: SOFT }]);
    expect(glows(), "nothing of hers").toEqual([]);
    expect(section.classList.contains(AGENT_VISITING)).toBe(true);
    expect(section.classList.contains(VISITING)).toBe(false);
    expect(section.style.getPropertyValue("--agent-glow")).toBe(String(SOFT));
    leave();
    await settle();
    expect(store.get().agentWindows).toEqual([]);
    expect(section.classList.contains(AGENT_VISITING)).toBe(false);
  });

  it("nothing fades with reduced motion: lit at once and dark at once", async () => {
    reduced = true;
    const visiting = mountVisiting(ctx());
    const leave = visiting.enter("endue.mail");
    expect(glows()).toEqual([{ id: "endue.mail", glow: 1 }]);
    leave();
    await settle();
    expect(glows()).toEqual([]);
  });

  it("a window she turns to again while it goes dark comes back up", async () => {
    const visiting = mountVisiting(ctx());
    visiting.enter("endue.mail")();
    clock.advance(16);
    visiting.enter("endue.mail");
    clock.advance(GLOW_OUT_MS);
    clock.advance(GLOW_OUT_MS);
    await settle();
    expect(glows()).toEqual([{ id: "endue.mail", glow: 1 }]);
  });

  it("the window the person is using glows only faintly, and fully again once focus leaves it", async () => {
    reduced = true;
    const placed = { id: "endue.mail", app: "endue.mail", x: 0, y: 0, w: 9, h: 9, pinned: false };
    const other = { ...placed, id: "endue.notes", app: "endue.notes" };
    store.set((s) => ({ wm: { ...s.wm, windows: { [s.wm.here]: [placed, other] } } }));
    store.set({ focused: "endue.mail" });
    expect(windowInUse(store.get())).toBe("endue.mail");
    const visiting = mountVisiting(ctx());
    visiting.enter("endue.mail");
    visiting.enter("endue.notes");
    expect(glows()).toEqual([
      { id: "endue.mail", glow: QUIET },
      { id: "endue.notes", glow: USE },
    ]);
    store.set({ focused: "endue.notes" });
    await settle();
    expect(glows()).toEqual([
      { id: "endue.mail", glow: USE },
      { id: "endue.notes", glow: QUIET },
    ]);
    store.set({ focused: null });
    await settle();
    expect(glows().map((w) => w.glow)).toEqual([USE, USE]);
  });

  it("a desk has one account of them", () => {
    const one = ctx();
    expect(visitingOf(one)).toBe(visitingOf({ ...one }));
    expect(visitingOf({ ...one, store: new Store(sampleState("en", 0)) })).not.toBe(
      visitingOf(one),
    );
  });

  it("shown calm a window glows at most half, off not at all, and it follows a change at once (ADR 0767)", async () => {
    reduced = true;
    const settings = new Settings();
    settings.setDefaults(THREADS_SETTINGS);
    settings.set(THREADS_INTENSITY, "calm");
    const runtime = { settings } as unknown as ShellCtx["runtime"];
    const visiting = mountVisiting({ ...ctx(), runtime });
    visiting.enter("endue.mail");
    clock.advance(16);
    await settle();
    expect(glows()).toEqual([{ id: "endue.mail", glow: 0.5 }]);
    settings.set(THREADS_INTENSITY, "off");
    clock.advance(16);
    await settle();
    expect(glows()).toEqual([]);
    settings.set(THREADS_INTENSITY, "rich");
    clock.advance(16);
    await settle();
    expect(glows()).toEqual([{ id: "endue.mail", glow: USE }]);
  });
});
