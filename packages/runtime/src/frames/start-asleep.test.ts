// Apps that start asleep (#590, ADR 0070): the host mounts them without a surface, registers
// their manifest commands, and opens the surface on first use. Frames are played by the test.
import { type AppInfo, BridgeClient, type BridgeEvent, browserStub } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { AppHost } from "../apps";
import { startsAsleep, startWindows } from "./start-asleep";

type Placement = "center" | "floating" | "left" | "right" | "bottom" | "overlay";

/** A ready, enabled UI app with one surface, and a command of its own. */
function app(id: string, placement: Placement = "center", more: object = {}): AppInfo {
  return {
    id,
    status: "ready",
    enabled: true,
    builtIn: false,
    revision: 1,
    manifest: {
      id,
      version: "0.1.0",
      kind: "ui",
      entry: "ui/index.html",
      surfaces: [{ id: "main", title: id, placement }],
      contributes: { commands: [{ id: `${id}.hello`, title: "Hello" }] },
      ...more,
    },
  } as AppInfo;
}

type Posted = { type: string; name?: string; call?: number; event?: BridgeEvent };

/**
 * A host whose `asleep` windows start asleep, over frames that record what they are sent; `windows`
 * are those of an app that starts with others than its first alone.
 */
async function host(apps: AppInfo[], asleep: string[], windows: Record<string, string[]> = {}) {
  const registered: Array<{ id: string; caller: string | undefined }> = [];
  const stub = browserStub({
    "app.list": () => ({ apps }),
    "cmd.register": (params, caller) => {
      registered.push({ id: params.id, caller });
      return {};
    },
  });
  let receive = (_event: MessageEvent) => {};
  const win = {
    addEventListener: (_type: string, listener: typeof receive) => {
      receive = listener;
    },
    removeEventListener() {},
  } as unknown as Window;
  const frames = new Map<string, Window & { posted: Posted[] }>();
  const opened: string[] = [];
  const open = vi.fn((spec: { id: string }) => {
    opened.push(spec.id);
    const posted: Posted[] = [];
    frames.set(spec.id, {
      posted,
      postMessage: (m: Posted) => posted.push(m),
    } as unknown as Window & { posted: Posted[] });
  });
  const close = vi.fn();
  const show = vi.fn();
  const uncover = vi.fn();
  const apps_ = new AppHost(
    {
      bridge: new BridgeClient(stub),
      win,
      open,
      close,
      reload() {},
      show,
      uncover,
      frame: (id) => frames.get(id) ?? null,
      wake: () => false,
      atStart: async () => ({ asleep: new Set(asleep), windows: new Map(Object.entries(windows)) }),
    },
    { url: () => "about:blank" },
  );
  await apps_.start();
  await new Promise((resolve) => setTimeout(resolve, 0));
  /** The frame of `id` says hello, as the SDK does once its page loaded. */
  const hello = (id: string) =>
    receive({ source: frames.get(id), data: { type: "desk:hello" } } as unknown as MessageEvent);
  const reply = (id: string, call: number | undefined, result: unknown) =>
    receive({
      source: frames.get(id),
      data: { type: "desk:reply", call, ok: true, result },
    } as unknown as MessageEvent);
  const posted = (id: string) => frames.get(id)?.posted ?? [];
  return { stub, host: apps_, opened, close, show, uncover, registered, hello, reply, posted };
}

describe("an app that starts asleep (#590)", () => {
  it("an app the host starts asleep does not mount: no surface opens, its manifest commands are registered and asleep() says so", async () => {
    const {
      host: apps,
      opened,
      registered,
    } = await host([app("test.asleep"), app("test.awake")], ["test.asleep"]);
    expect(opened).toEqual(["test.awake"]);
    expect(apps.mounted()).toEqual(["test.asleep", "test.awake"]);
    expect(apps.asleep("test.asleep")).toBe(true);
    expect(apps.asleep("test.awake")).toBe(false);
    expect(registered).toContainEqual({ id: "test.asleep.hello", caller: "test.asleep" });
    apps.stop();
  });

  it("a command invocation wakes it: its surface opens and the invocation reaches the frame after its hello", async () => {
    const {
      stub,
      host: apps,
      opened,
      hello,
      posted,
    } = await host([app("test.asleep")], ["test.asleep"]);
    const invoked = {
      event: "cmd.invoked",
      data: { invocationId: "i-1", id: "test.asleep.hello", caller: "desk" },
    } as unknown as BridgeEvent;
    stub.emit(invoked);
    expect(opened).toEqual(["test.asleep"]);
    // It still sleeps until its frame says hello: what needs its answer waits for that.
    expect(apps.asleep("test.asleep")).toBe(true);
    expect(posted("test.asleep")).toEqual([]);

    hello("test.asleep");
    expect(apps.asleep("test.asleep")).toBe(false);
    const types = posted("test.asleep").map((m) => m.event?.event ?? m.type);
    expect(types).toEqual(["desk:init", "cmd.invoked"]);
    // Woken once: a second invocation goes straight to the frame.
    stub.emit(invoked);
    expect(opened).toEqual(["test.asleep"]);
    apps.stop();
  });

  it.each([
    ["the person's command", "desk", true],
    ["an agent's", "agent:codex", false],
    ["another app's", "test.other", false],
  ])("%s that wakes it puts away the view over its window: %s, %s", async (_, caller, away) => {
    const { stub, host: apps, opened, uncover } = await host([app("test.asleep")], ["test.asleep"]);
    const data = { invocationId: "i-1", id: "test.asleep.hello", caller };
    stub.emit({ event: "cmd.invoked", data } as unknown as BridgeEvent);
    expect(opened).toEqual(["test.asleep"]);
    expect(uncover).toHaveBeenCalledTimes(away ? 1 : 0);
    apps.stop();
  });

  it("a request (a palette provider, desk.files.visit) and a launch wake it too, and unmounting one that never woke closes nothing", async () => {
    const {
      host: apps,
      opened,
      close,
      show,
      hello,
      reply,
      posted,
    } = await host(
      [app("test.notes"), app("test.git"), app("test.mail")],
      ["test.notes", "test.git", "test.mail"],
    );
    const visit = apps.request("test.notes", "desk.files.visit", { path: "~/a.md" });
    expect(opened).toEqual(["test.notes"]);
    hello("test.notes");
    await new Promise((resolve) => setTimeout(resolve, 0));
    const asked = posted("test.notes").find((m) => m.name === "desk.files.visit");
    expect(asked?.type).toBe("desk:command");
    reply("test.notes", asked?.call, { ok: true });
    await expect(visit).resolves.toEqual({ ok: true });

    await apps.launch("test.git");
    expect(opened).toEqual(["test.notes", "test.git"]);
    expect(show).toHaveBeenCalledWith("test.git", true);

    // The shell wakes what its layout places; waking one that is awake does nothing.
    apps.wake("test.notes");
    expect(opened).toEqual(["test.notes", "test.git"]);

    apps.unmount("test.mail");
    expect(close).not.toHaveBeenCalled();
    expect(apps.mounted()).not.toContain("test.mail");
    apps.unmount("test.git");
    expect(close).toHaveBeenCalledWith("test.git");
    apps.stop();
  });

  it("turning it on again, as desk.display.show does for an app with no surface, opens its surface", async () => {
    const { stub, host: apps, opened } = await host([app("test.notes")], ["test.notes"]);
    stub.emit({
      event: "app.changed",
      data: { app: "test.notes", change: "enabled", revision: 1 },
    } as BridgeEvent);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(opened).toEqual(["test.notes"]);
    apps.stop();
  });
});

describe("startsAsleep", () => {
  it("every app that is on, whose surface is a window and that the session does not show starts asleep, autoload and native ones too (ADR 0456)", () => {
    const off = { ...app("p.off"), enabled: false };
    const policy = { ...app("p.policy"), manifest: { id: "p.policy", kind: "policy" } };
    const bare = app("p.bare");
    delete bare.manifest?.surfaces;
    const apps = [
      app("p.window"),
      app("p.floating", "floating"),
      bare,
      app("p.shown"),
      app("p.file"),
      app("p.second"),
      app("p.auto", "center", { autoload: true }),
      app("p.native", "center", { kind: "native" }),
      app("p.left", "left"),
      app("p.right", "right"),
      app("p.dock", "bottom"),
      app("p.palette", "overlay"),
      off,
      policy,
    ] as AppInfo[];
    // The second window of an app open by it alone counts too (ADR 0212).
    const shown = new Set(["p.shown", "p.file", "p.second@2"]);
    const windows = ["p.auto", "p.bare", "p.floating", "p.native", "p.window"];
    expect([...startsAsleep(apps, shown)].sort()).toEqual(windows);
    // A first start: no session shows anything.
    expect([...startsAsleep(apps, new Set())].sort()).toEqual(
      [...windows, ...["p.file", "p.second", "p.shown"]].sort(),
    );
    // Safe mode, which goes by no session.
    expect([...startsAsleep(apps, undefined)]).toEqual([]);
  });

  it("an app that fills a role of the desk's mounts, shown or not", () => {
    const apps = [app("p.rail", "right"), app("p.window")];
    const options = { windows: true, parts: new Set(["p.rail"]) };
    expect([...startsAsleep(apps, new Set(), options)]).toEqual(["p.window"]);
  });

  it("on a desk whose window host holds the side surfaces too, a side window the session does not show starts asleep: one the person closed stays closed (issue 163, finding 3)", () => {
    const apps = [
      app("p.window"),
      app("p.shown"),
      app("p.left", "left"),
      app("p.right", "right"),
      app("p.side", "right"),
      app("p.dock", "bottom"),
      app("p.palette", "overlay"),
    ] as AppInfo[];
    const shown = new Set(["p.shown", "p.side"]);
    expect([...startsAsleep(apps, shown, { windows: true })].sort()).toEqual([
      "p.left",
      "p.right",
      "p.window",
    ]);
    expect([...startsAsleep(apps, shown, { windows: false })]).toEqual(["p.window"]);
    expect([...startsAsleep(apps, undefined, { windows: true })]).toEqual([]);
  });
});

describe("an app's later windows at a start (ADR 0456)", () => {
  const A = "p.app";
  const plan = (shown: string[], away: string[] = [], options = {}) => {
    const apps = [app(A), app("p.other"), app("p.palette", "overlay")];
    const { asleep, windows } = startWindows(apps, new Set(shown), new Set(away), options);
    return { windows: windows.get(A), asleep: [...asleep].filter((id) => id.startsWith(A)) };
  };

  it("one the session shows opens, beside the first or alone, as it was", () => {
    expect(plan([`${A}@3`, A, `${A}@2`])).toEqual({ windows: [A, `${A}@2`, `${A}@3`], asleep: [] });
    expect(plan([`${A}@2`])).toEqual({ windows: [`${A}@2`], asleep: [] });
  });

  it("one in the drawer starts asleep, and so does a first window that is there", () => {
    expect(plan([A], [`${A}@2`])).toEqual({ windows: [A, `${A}@2`], asleep: [`${A}@2`] });
    expect(plan([`${A}@2`], [A])).toEqual({ windows: [A, `${A}@2`], asleep: [A] });
    expect(plan([], [`${A}@2`])).toEqual({ windows: [A, `${A}@2`], asleep: [A, `${A}@2`] });
  });

  it("an app with its first window alone, or none, starts as before, and so does every app in safe mode", () => {
    expect(plan([A])).toEqual({ windows: undefined, asleep: [] });
    expect(plan([], [A])).toEqual({ windows: undefined, asleep: [A] });
    expect(startWindows([app(A)], undefined, new Set([`${A}@2`]))).toEqual({
      asleep: new Set(),
      windows: new Map(),
    });
  });

  it("an overlay has none, a role's app always has its first, and a key no window has is nothing", () => {
    expect(startWindows([app(A, "overlay")], new Set([`${A}@2`]), new Set()).windows).toEqual(
      new Map(),
    );
    expect(plan([`${A}@2`], [], { parts: new Set([A]) })).toEqual({
      windows: [A, `${A}@2`],
      asleep: [],
    });
    expect(plan([A, `${A}@1`, `${A}@02`, `${A}@x`])).toEqual({ windows: undefined, asleep: [] });
  });

  it("the host opens each on its own key, and the next new window takes a number none has", async () => {
    const started = await host([app(A)], [`${A}@3`], { [A]: [A, `${A}@2`, `${A}@3`] });
    const { host: apps, opened } = started;
    expect(opened).toEqual([A, `${A}@2`]);
    expect(apps.instances(A)).toEqual([A, `${A}@2`, `${A}@3`]);
    apps.wake(`${A}@3`);
    expect(opened).toEqual([A, `${A}@2`, `${A}@3`]);
    expect(apps.another(A)).toBe(`${A}@4`);
    apps.stop();
  });

  it("an app open in its second window alone is that window: a launch shows it", async () => {
    const { host: apps, opened, show } = await host([app(A)], [], { [A]: [`${A}@2`] });
    await apps.launch(A);
    expect(opened).toEqual([`${A}@2`]);
    expect(show).toHaveBeenLastCalledWith(`${A}@2`, true);
    apps.stop();
  });
});
