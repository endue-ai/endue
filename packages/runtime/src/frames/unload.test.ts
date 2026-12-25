// @vitest-environment jsdom
// Windows out of the live set are unloaded and their state kept (ADR 0070), on the runtime itself:
// the browser stub's core, app frames played by the test (they say hello and answer as the SDK
// would), fake timers, and a window host whose live set the test decides. Which windows the set
// keeps (desk.surfaces.live, desk.display.unload-after, the least recently focused first) is the
// window manager's budget (crates/desk-wm `host/budget.rs`, tests/host.rs, ADR 0134, #83); the
// runtime carries the set out.
import type { AppManifest } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import display from "../../../../apps/display/app.json";
import { browserCore } from "../bridge/core";
import { createRuntime, type WindowHost } from "../runtime";
import { LOADING_MS } from "./install";
import { openApps } from "./testing";

const STATE = "ui.surface.state";

type Message = { type: string; name?: string; call?: number; [field: string]: unknown };
/** How an app answers ui.surface.state: as the SDK with a provider, without one, too much, or not at all. */
type Answer = "state" | "refuse" | "big" | "silent";

const centre = (id: string): AppManifest => ({
  id,
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  surfaces: [{ id: "main", title: id.toUpperCase(), placement: "center" }],
});

/** One app's frame, played by the test: what the runtime posted to it, and its answers. */
class App {
  messages: Message[] = [];
  answer: Answer = "state";
  kept: unknown = { count: 3 };

  constructor(readonly id: string) {}

  section(): HTMLElement | null {
    return document.querySelector(`[data-surface="${this.id}"]`);
  }

  frame(): HTMLIFrameElement | null {
    return this.section()?.querySelector("iframe") ?? null;
  }

  /** Its page loaded: listen as the SDK does and say hello. */
  connect(): void {
    const win = this.frame()?.contentWindow;
    if (!win) throw new Error(`${this.id} has no frame`);
    win.addEventListener("message", (event) => this.#heard(event.data as Message));
    this.send({ type: "desk:hello" });
  }

  send(data: Message): void {
    const source = this.frame()?.contentWindow;
    if (!source) throw new Error(`${this.id} has no frame`);
    window.dispatchEvent(new MessageEvent("message", { data, source }));
  }

  inits(): Message[] {
    return this.messages.filter((m) => m.type === "desk:init");
  }

  asked(): Message[] {
    return this.messages.filter((m) => m.type === "desk:command" && m.name === STATE);
  }

  #heard(message: Message): void {
    this.messages.push(message);
    if (message.type !== "desk:command" || message.name !== STATE) return;
    const call = message.call;
    if (this.answer === "silent") return;
    if (this.answer === "refuse") {
      const error = { code: "unknown_command", message: "no handler" };
      this.send({ type: "desk:reply", call, ok: false, error });
      return;
    }
    const state = this.answer === "big" ? { text: "x".repeat(70 * 1024) } : this.kept;
    this.send({ type: "desk:reply", call, ok: true, result: { state } });
  }
}

/** Let `ms` pass, then let what it set off settle: messages to frames go by timer in jsdom. */
async function flush(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
}

/** The runtime over apps `ids`, in the windows of a host that decides a live set unless `bare`. */
async function desk(ids: string[], bare = false) {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"],
  });
  const root = document.createElement("div");
  const windows = document.createElement("div");
  document.body.replaceChildren(root, windows);
  let live: Set<string> | undefined;
  const listeners = new Set<() => void>();
  const host: WindowHost = {
    adopt: (_spec, section) => windows.append(section),
    release: () => {},
    live: () => live,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  // desk.display brings desk.display.show and the settings' defaults.
  const manifests = [display as AppManifest, ...ids.map(centre)];
  const core = browserCore({ manifests });
  const runtime = createRuntime({
    root,
    bridge: core.client,
    // The desk speaks Korean here: desk.language's system follows it (ADR 0250).
    language: "ko",
    apps: { url: (id, path, revision) => `/apps/${id}/${path}?v=${revision}` },
    ...(bare ? {} : { windows: host }),
  });
  let started = false;
  void openApps(runtime).then(() => {
    started = true;
  });
  for (let i = 0; i < 50 && !started; i++) await flush(10);
  const apps = Object.fromEntries(ids.map((id) => [id, new App(id)]));
  for (const app of Object.values(apps)) app.connect();
  await flush();
  /** The window host's live set is `next` now. */
  const keep = async (...next: string[]) => {
    live = new Set(next);
    for (const listener of [...listeners]) listener();
    await flush();
  };
  const leaveOut = (id: string) => keep(...[...(live ?? ids)].filter((other) => other !== id));
  const letIn = (id: string) => keep(...(live ?? []), id);
  const hide = async (id: string) => {
    apps[id]?.send({ type: "desk:visible", visible: false });
    await flush();
  };
  const unloaded = (id: string) =>
    apps[id]?.frame() === null &&
    apps[id]?.section()?.querySelector(".desk-surface-placeholder") !== null;
  return { runtime, core, apps, keep, leaveOut, letIn, hide, unloaded };
}

/** What a browser does when a frame's page focuses one of its elements (jsdom leaves the events out). */
function takeFocus(frame: HTMLIFrameElement | null | undefined): void {
  if (!frame) throw new Error("no frame");
  frame.focus();
  frame.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("windows out of the live set are unloaded and their state kept", () => {
  it("a window left out is asked for its state and unloaded to a placeholder; the focus and the buffer list stay", async () => {
    const d = await desk(["a.one", "b.two"]);
    d.runtime.focusSurface("a.one");
    const buffers = d.runtime.buffers.list().map((b) => b.id);
    expect(d.apps["b.two"]?.asked()).toEqual([]);

    await d.leaveOut("b.two");
    expect(d.apps["b.two"]?.asked()).toMatchObject([{ args: { surface: "main" } }]);
    expect(d.unloaded("b.two")).toBe(true);
    expect(d.apps["b.two"]?.section()?.textContent).toContain("B.TWO");
    expect(d.unloaded("a.one")).toBe(false);
    expect(d.runtime.shortcuts.focused).toBe("a.one");
    expect(d.runtime.buffers.list().map((b) => b.id)).toEqual(buffers);
    expect(d.runtime.apps?.mounted()).toEqual(["a.one", "b.two"]);
  });

  it("let back in it remounts, and its init hands back the kept state; ctx.state still comes back", async () => {
    const d = await desk(["a.one", "b.two"]);
    const b = d.apps["b.two"];
    if (!b) throw new Error("no b.two");
    b.send({ type: "desk:state", state: { saved: true } });
    await d.leaveOut("b.two");
    expect(d.unloaded("b.two")).toBe(true);

    await d.letIn("b.two");
    expect(d.unloaded("b.two")).toBe(false);
    expect(b.frame()).not.toBeNull();
    b.messages = [];
    b.connect();
    await flush();
    expect(b.inits()).toEqual([
      { type: "desk:init", appId: "b.two", state: { saved: true }, restored: { count: 3 } },
    ]);
  });

  it("a sleeping window offers Reload, and desk.frames.reload wakes it with its state (#54)", async () => {
    const d = await desk(["a.one", "b.two"]);
    const b = d.apps["b.two"];
    if (!b) throw new Error("no b.two");
    await d.leaveOut("b.two");
    expect(d.unloaded("b.two")).toBe(true);
    // The compositor draws its last frame greyed under these words, Reload its button (#54).
    const button = b.section()?.querySelector(".desk-surface-placeholder button");
    expect(button?.textContent).toBe("다시 불러오기");
    expect(b.section()?.querySelector(".desk-surface-placeholder")?.textContent).toBe(
      "B.TWO보이지 않는 동안 내려 두었습니다. 다시 보이면 불러옵니다.다시 불러오기",
    );
    expect(await d.runtime.commands.run("desk.frames.reload", { app: "b.two" })).toBe("responding");
    await flush();
    expect(d.unloaded("b.two")).toBe(false);
    b.messages = [];
    b.connect();
    await flush();
    expect(b.inits()).toMatchObject([{ type: "desk:init", restored: { count: 3 } }]);
    // A frame neither stopped nor asleep is refused.
    await expect(d.runtime.commands.run("desk.frames.reload", { app: "a.one" })).rejects.toThrow(
      "neither stopped nor asleep",
    );
  });

  it("a window put to sleep after desk.language changed says Reload in that language (#1680)", async () => {
    const d = await desk(["a.one", "b.two"]);
    d.runtime.settings.set("desk.language", "en");
    await flush();
    await d.leaveOut("b.two");
    expect(d.unloaded("b.two")).toBe(true);
    const stand = d.apps["b.two"]?.section()?.querySelector(".desk-surface-placeholder");
    expect(stand?.querySelector("button")?.textContent).toBe("Reload");
    expect(stand?.textContent).toContain("Unloaded while out of sight.");
  });

  it("an app that does not answer, answers unknown_command or more than 64 KiB comes back cold", async () => {
    const ids = ["a.silent", "b.refuse", "c.big"];
    const d = await desk(ids);
    const answers: Answer[] = ["silent", "refuse", "big"];
    ids.forEach((id, i) => {
      const app = d.apps[id];
      if (app) app.answer = answers[i] ?? "state";
    });
    await d.keep();
    // The silent one is given two seconds to answer, then unloaded all the same.
    expect(d.unloaded("a.silent")).toBe(false);
    await flush(2_000);
    for (const id of ids) expect(d.unloaded(id)).toBe(true);

    for (const id of ids) {
      await d.letIn(id);
      const app = d.apps[id];
      if (!app) throw new Error(`no ${id}`);
      app.messages = [];
      app.connect();
      await flush();
      expect(app.inits()).toEqual([{ type: "desk:init", appId: id }]);
    }
  });

  it("the surface the keys go to keeps its frame whatever the set says; focusing a sleeping one wakes it with its state", async () => {
    const d = await desk(["a.one", "b.two", "c.three"]);
    d.runtime.focusSurface("a.one");
    await flush();
    await d.keep();
    expect(["a.one", "b.two", "c.three"].map(d.unloaded)).toEqual([false, true, true]);

    // Focusing a sleeping surface wakes it, left out as it is, with the state it kept.
    d.runtime.focusSurface("c.three");
    await flush();
    expect(d.unloaded("c.three")).toBe(false);
    const c = d.apps["c.three"];
    if (!c) throw new Error("no c.three");
    c.messages = [];
    c.connect();
    await flush();
    expect(c.inits()).toEqual([{ type: "desk:init", appId: "c.three", restored: { count: 3 } }]);
    // The one the keys left is left out of the set: it goes.
    expect(d.unloaded("a.one")).toBe(true);
  });

  it("a frame loading again for a request is not put back to sleep before its hello", async () => {
    const d = await desk(["a.one", "b.two"]);
    d.runtime.focusSurface("a.one");
    await d.leaveOut("b.two");
    expect(d.unloaded("b.two")).toBe(true);

    // A request loads it, left out as it is: it waits for its hello, not asleep again.
    d.runtime.apps?.command("b.two", "desk.buffers.show", { buffer: "x" });
    await flush(3_000);
    expect(d.unloaded("b.two")).toBe(false);
    const b = d.apps["b.two"];
    if (!b) throw new Error("no b.two");
    b.messages = [];
    b.connect();
    await flush();
    // Its kept state and what waited for it arrive; then, answered, it sleeps again once its
    // grace ends.
    expect(b.inits()).toEqual([{ type: "desk:init", appId: "b.two", restored: { count: 3 } }]);
    expect(b.messages.map((m) => m.name).filter(Boolean)).toContain("desk.buffers.show");
    const call = b.messages.find((m) => m.name === "desk.buffers.show")?.call;
    b.send({ type: "desk:reply", call, ok: true, result: {} });
    await flush(LOADING_MS);
    expect(d.unloaded("b.two")).toBe(true);
  });

  it("a frame that focuses itself as it loads again does not take the focus from where it is", async () => {
    const d = await desk(["a.one", "b.two"]);
    d.runtime.focusSurface("a.one");
    const before = document.activeElement;
    await d.leaveOut("b.two");
    expect(d.unloaded("b.two")).toBe(true);

    // A request loads it again out of sight; as it mounts it focuses its view, as many apps do.
    d.runtime.apps?.command("b.two", "desk.buffers.show", { buffer: "x" });
    await flush();
    takeFocus(d.apps["b.two"]?.frame());
    expect(document.activeElement).toBe(before);
    expect(d.runtime.shortcuts.focused).toBe("a.one");

    // Browsers that only blur the desk's window are heard too.
    d.apps["b.two"]?.frame()?.focus();
    window.dispatchEvent(new FocusEvent("blur"));
    await flush();
    expect(document.activeElement).toBe(before);

    // In a window in the background no event says so at all (WKWebView): it is looked at often,
    // also when the app focuses itself late, after waiting for something (the set has let it
    // in meanwhile, so it stays past its grace).
    await d.letIn("b.two");
    await flush(20_000);
    d.apps["b.two"]?.frame()?.focus();
    await flush(300);
    expect(document.activeElement).toBe(before);

    // Once the person points at it, they can move into it as into any frame.
    d.apps["b.two"]?.frame()?.dispatchEvent(new PointerEvent("pointerover"));
    takeFocus(d.apps["b.two"]?.frame());
    expect(document.activeElement).toBe(d.apps["b.two"]?.frame());
    expect(d.runtime.shortcuts.focused).toBe("b.two");
  });

  it("with nothing focused, a frame loading again that focuses itself gives the focus back to the desk", async () => {
    const d = await desk(["a.one", "b.two"]);
    (document.activeElement as HTMLElement | null)?.blur();
    await d.leaveOut("b.two");
    expect(d.unloaded("b.two")).toBe(true);
    d.runtime.apps?.command("b.two", "desk.buffers.show", { buffer: "x" });
    await flush();
    d.apps["b.two"]?.frame()?.focus();
    await flush(300);
    expect(document.activeElement).toBe(document.body);
    expect(d.runtime.shortcuts.focused).toBeNull();
  });

  it("Tab through the desk lets the focus into a frame loading again", async () => {
    const d = await desk(["a.one", "b.two"]);
    d.runtime.focusSurface("a.one");
    await d.leaveOut("b.two");
    expect(d.unloaded("b.two")).toBe(true);
    d.runtime.apps?.command("b.two", "desk.buffers.show", { buffer: "x" });
    await flush();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    takeFocus(d.apps["b.two"]?.frame());
    await flush(300);
    expect(document.activeElement).toBe(d.apps["b.two"]?.frame());
  });

  it("without a window host that decides a live set, hidden surfaces keep their frames", async () => {
    const d = await desk(["a.one", "b.two"], true);
    await d.hide("a.one");
    await d.hide("b.two");
    await flush(24 * 3_600_000);
    expect(d.unloaded("a.one")).toBe(false);
    expect(d.unloaded("b.two")).toBe(false);
  });

  it("a request to an unloaded app loads its frame again and arrives after its hello; the app stays mounted and on", async () => {
    const d = await desk(["a.one", "b.two"]);
    await d.leaveOut("b.two");
    expect(d.unloaded("b.two")).toBe(true);

    d.runtime.apps?.command("b.two", "desk.buffers.show", { buffer: "x" });
    await flush();
    const b = d.apps["b.two"];
    if (!b) throw new Error("no b.two");
    expect(b.frame()).not.toBeNull();
    b.messages = [];
    b.connect();
    await flush();
    // Its init first, the theme every app gets, then what waited for it.
    const heard = b.messages.map((m) => m.name ?? m.type).filter((m) => m !== "desk:theme");
    expect(heard).toEqual(["desk:init", "desk.buffers.show"]);
    expect(d.runtime.apps?.mounted()).toEqual(["a.one", "b.two"]);
    expect(d.core.apps.find((p) => p.id === "b.two")?.enabled).toBe(true);
    const methods = d.core.stub.log.map((entry) => entry.request.method);
    expect(methods).not.toContain("app.setEnabled");
  });
});
