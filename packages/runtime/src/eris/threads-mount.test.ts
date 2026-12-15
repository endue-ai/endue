// The store's threads of Eris's work (ADR 0760): kept as her tasks change and as time passes, each
// with the windows it ends on.
import { beforeEach, describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import { Settings } from "../settings";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { Ticker } from "../shell/ticker";
import type { ErisTask } from "./tasks";
import { BACK_MS, DONE_LEVEL, OUT_MS } from "./threads";
import { mountThreads, placedOf, threadsOf, windowsFor } from "./threads-mount";
import { THREADS_INTENSITY, THREADS_SETTINGS } from "./threads-settings";
import type { Row } from "./turn-model";

const mail = (state: Row["state"]): Row => ({
  key: "app:endue.mail",
  kind: "app",
  name: "Mail",
  state,
  calls: 1,
});

const task = (steps: Row[], more: Partial<ErisTask> = {}): ErisTask => ({
  key: 1,
  n: 1,
  line: "Check my mail",
  spoken: false,
  state: "running",
  startedAt: 0,
  calls: 1,
  steps,
  ...more,
});

describe("the threads on the desk", () => {
  let clock: ManualClock;
  let store: Store;
  let reduced = false;
  const ctx = () => ({ store, ticker: new Ticker(clock), reduced: () => reduced });
  const threads = () => store.get().erisThreads;
  const tasks = (erisTasks: ErisTask[]) => store.set({ erisTasks });

  beforeEach(() => {
    clock = new ManualClock();
    const s = emptyState("en");
    const placed = { id: "w5", app: "endue.mail", x: 0, y: 0, w: 9, h: 9, pinned: false };
    store = new Store({ ...s, wm: { ...s.wm, windows: { [s.wm.here]: [placed] } } });
    reduced = false;
  });

  it("grows out to the app's window, stays while she is there, fades when done, then runs back", () => {
    const end = mountThreads(ctx());
    tasks([task([mail("working")])]);
    expect(threads().map((t) => [t.id, t.phase, t.colour, t.windows])).toEqual([
      ["1:app:endue.mail", "out", "gold", ["w5"]],
    ]);
    clock.advance(OUT_MS);
    expect(threads()[0]).toMatchObject({ phase: "on", since: OUT_MS, level: 1 });
    tasks([task([mail("done")])]);
    expect(threads()[0]).toMatchObject({ phase: "faded", level: DONE_LEVEL });
    tasks([task([mail("done")], { state: "done", endedAt: clock.now() })]);
    expect(threads()[0]?.phase).toBe("back");
    clock.advance(BACK_MS);
    expect(threads()).toEqual([]);
    end();
  });

  it("shown calm or off, a thread is there at once and gone at once, and still worked out (ADR 0767)", () => {
    const settings = new Settings();
    settings.setDefaults(THREADS_SETTINGS);
    settings.set(THREADS_INTENSITY, "calm");
    const runtime = { settings } as unknown as ShellCtx["runtime"];
    const end = mountThreads({ ...ctx(), runtime });
    tasks([task([mail("working")])]);
    expect(threads()[0]).toMatchObject({ phase: "on", since: 0 });
    settings.set(THREADS_INTENSITY, "off");
    tasks([task([mail("done")], { state: "done", endedAt: clock.now() })]);
    expect(threads(), "no running back").toEqual([]);
    tasks([task([mail("working")], { key: 2 })]);
    expect(threads().map((t) => [t.id, t.phase])).toEqual([["2:app:endue.mail", "on"]]);
    end();
  });

  it("waits while a line is on its way into her or she reads it, then leaves her from then", () => {
    const end = mountThreads(ctx());
    store.set({ erisReading: 1 });
    tasks([task([mail("working")])]);
    expect(threads(), "nothing leaves her before she has read the line").toEqual([]);
    clock.advance(1200);
    expect(threads()).toEqual([]);
    store.set({ erisReading: 0 });
    expect(threads()[0]).toMatchObject({ phase: "out", since: 1200 });
    clock.advance(OUT_MS);
    expect(threads()[0]?.phase).toBe("on");
    end();
  });

  it("ends beside her when no window shows its place, and on a window opened later", () => {
    const end = mountThreads(ctx());
    const files = { ...mail("working"), key: "app:endue.files", name: "Files" };
    tasks([task([files])]);
    expect(threads()[0]?.windows).toEqual([]);
    store.set((s) => ({
      wm: {
        ...s.wm,
        windows: {
          [s.wm.here]: [{ id: "w6", app: "endue.files", x: 0, y: 0, w: 9, h: 9, pinned: false }],
        },
      },
    }));
    expect(threads()[0]?.windows).toEqual(["w6"]);
    end();
  });

  it("is one account per desk, and ending it leaves no thread", () => {
    reduced = true;
    const c = ctx();
    const end = threadsOf(c);
    expect(threadsOf(c)).toBe(end);
    tasks([task([mail("working")])]);
    expect(threads()[0]?.phase, "with reduced motion it is there at once").toBe("on");
    end();
    expect(threads()).toEqual([]);
    expect(threadsOf(c)).not.toBe(end);
  });

  it("an agent's thread ends on its window when the desktop in front shows it", () => {
    const s = store.get();
    const placed = { id: "local:codex", app: "local:codex", x: 0, y: 0, w: 9, h: 9, pinned: false };
    store.set({ wm: { ...s.wm, windows: { [s.wm.here]: [placed] } } });
    const thread = {
      id: "1:handed:b1-1",
      task: 1,
      place: "handed:b1-1",
      kind: "handed" as const,
      name: "Codex",
      view: "local:codex",
      colour: "blue" as const,
      phase: "on" as const,
      since: 0,
      level: 1,
      calls: 1,
      lead: false,
    };
    expect(windowsFor(store.get(), thread)).toEqual(["local:codex"]);
    expect(windowsFor(store.get(), { ...thread, view: "local:claude" })).toEqual([]);
    // With its window there, it ends on the window; else on its profile, else on its bar row.
    expect(placedOf(store.get(), thread)).toMatchObject({ windows: ["local:codex"] });
    expect(placedOf(store.get(), thread).on).toBeUndefined();
    const claude = { ...thread, view: "local:claude", name: "Claude Code" };
    expect(placedOf(store.get(), claude)).toMatchObject({ windows: [], on: "bar" });
    store.set({ floats: [{ view: "local:claude" }] });
    expect(placedOf(store.get(), claude)).toMatchObject({ windows: [], on: "float" });
    // A handed thread says what its agent does now, then what it did (JN-02).
    const rows = (state: "running" | "done", text = "") =>
      [{ id: "b1-1", batch: "b1", source: "local", agent: "claude", name: "Claude Code" }].map(
        (r) => ({ ...r, task: "Group", state, text, runId: "run-1" }) as never,
      );
    const handed = { ...claude, helpers: ["b1-1"] };
    store.set({
      helpers: rows("running"),
      localSteps: { "run-1": { tool: "Edit", detail: "/work/desk/src/notify-group.ts" } },
    });
    expect(placedOf(store.get(), handed).gist).toBe("Editing notify-group.ts");
    store.set({ helpers: rows("done", "Done: grouped the notices by the app they come from") });
    const said = placedOf(store.get(), handed).gist ?? "";
    expect([...said].length).toBeLessThanOrEqual(40);
    expect(said.startsWith("grouped the notices")).toBe(true);
    // A thread to an app's place with no window keeps ending beside her.
    const app = { ...thread, kind: "app" as const, view: undefined, provider: "endue.files" };
    expect(placedOf(store.get(), app).on).toBeUndefined();
    // A thread carrying a baton says what it is (JN-03).
    expect(placedOf(store.get(), handed).relay).toBeUndefined();
    const baton = "From Codex (task b1-0):\n- Done: tests\n- Files it changed: a.ts";
    store.set({ helpers: rows("running").map((r: object) => ({ ...r, baton }) as never) });
    const relay = placedOf(store.get(), { ...handed, baton: "out" }).relay;
    expect(relay).toBe("Baton · Codex · 1 file");
  });

  it("an agent program's thread names the Git and terminal windows on its run's folder (JN-06)", () => {
    const s = store.get();
    const win = (id: string) => ({ id, app: id, x: 0, y: 0, w: 9, h: 9, pinned: false });
    const run = (runId: string, cwd: string) => ({ runId, agent: "codex", state: "running", cwd });
    store.set({
      wm: { ...s.wm, windows: { [s.wm.here]: [win("endue.git"), win("endue.terminal")] } },
      helpers: [{ id: "b1-1", batch: "b1", source: "local", agent: "codex", name: "Codex" }].map(
        (r) => ({ ...r, task: "Fix", state: "running", text: "", runId: "run-1" }) as never,
      ),
      localRuns: [run("run-2", "/elsewhere"), run("run-1", "/work/desk/apps")] as never,
      windowFolders: [
        { window: "endue.git", kind: "repo", folder: "/work/desk" },
        { window: "endue.terminal", kind: "shell", folder: "/elsewhere" },
      ],
    });
    const handed = {
      id: "1:handed:b1-1",
      task: 1,
      place: "handed:b1-1",
      kind: "handed" as const,
      name: "Codex",
      view: "local:codex",
      colour: "blue" as const,
      phase: "on" as const,
      since: 0,
      level: 1,
      calls: 1,
      lead: true,
      helpers: ["b1-1"],
    };
    // Its own run's repository, not the folder of another run of the same program.
    expect(placedOf(store.get(), handed)).toMatchObject({
      windows: [],
      on: "bar",
      looks: ["endue.git"],
    });
    // An agent she asks looks wherever any of its runs works.
    const asked = { ...handed, kind: "agent" as const, helpers: undefined };
    expect(placedOf(store.get(), asked).looks).toEqual(["endue.git", "endue.terminal"]);
    expect(placedOf(store.get(), { ...handed, view: "endue-agent:a1" }).looks).toBeUndefined();
  });
});
