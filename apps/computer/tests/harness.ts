// Mounts endue.computer on the SDK's test host: computer.* answered as desk-core answers it on its
// fake (Safari in front, TextEdit behind), each call kept with its params, and a view that keeps
// every model it was asked to draw. The SDK is imported by its workspace path.

import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost, type TestHost } from "../../../packages/app-sdk/src/testing/index";
import { StubError } from "../../../packages/bridge/src/index";
import { createComputer } from "../ui/app.js";
import type { Field } from "../ui/check.js";
import type { Presence, Shown } from "../ui/page.js";
import { catalogs } from "./say";

export type Handlers = NonNullable<Parameters<typeof createTestHost>[0]["handlers"]>;
export type Call = { method: string; params: Record<string, unknown> };
/** Answers that hold only what a test is about. */
export type Partly = Record<string, (params: never) => unknown>;
export const partly = (answers: Partly) => answers as unknown as Handlers;

const safari = { pid: 412, name: "Safari", bundleId: "com.apple.Safari", active: true };
const textedit = { pid: 530, name: "TextEdit", bundleId: "com.apple.TextEdit", active: false };
export const APPS = [safari, textedit].map((a) => ({ ...a, hidden: false, regular: true }));

/** A place on a picture of the main display (1440 by 900 points), as she says it: 0 to 1000. */
export const on = (x: number, y: number) => ({ x: (x / 1440) * 1000, y: (y / 900) * 1000 });
/** A part of that picture. */
export const part = (x: number, y: number, width: number, height: number) => {
  const [at, size] = [on(x, y), on(width, height)];
  return { ...at, width: size.x, height: size.y };
};

/** An act's answer, as the core gives it. */
const done = (summary: string) => ({ summary, events: 3, app: APPS[0] });

/** computer.* over the fake, recording every call; `over` replaces any. */
export function computerHandlers(calls: Call[], over: Handlers = {}): Handlers {
  const kept =
    (method: string, answer: (params: Record<string, unknown>) => unknown) =>
    (params: Record<string, unknown>) => {
      calls.push({ method, params });
      return answer(params);
    };
  const all: Record<string, (params: Record<string, unknown>) => unknown> = {
    "computer.permissions.status": () => ({
      accessibility: true,
      screenRecording: false,
      bundleId: "ai.endue.desktop",
      stopped: false,
    }),
    "computer.permissions.request": () => ({ granted: false }),
    "computer.permissions.open": () => ({}),
    "computer.apps.list": () => ({ apps: APPS }),
    "computer.apps.installed": () => ({ apps: [] }),
    "computer.apps.usage": () => ({
      apps: [{ pid: 530, name: "TextEdit", cpu: 180.4, memory: 3_221_225_472, processes: 3 }],
      cores: 10,
    }),
    // The running apps' icons, found by bundle id or name; any other app has none.
    "computer.apps.icons": (params) => ({
      icons: (params.apps as string[]).flatMap((wanted) => {
        const app = APPS.find((a) => a.bundleId === wanted || a.name === wanted);
        if (!app) return [];
        const image = `icon-of-${app.bundleId}`;
        return [
          { app: wanted, bundleId: app.bundleId, name: app.name, image, mediaType: "image/png" },
        ];
      }),
    }),
    "computer.screen.text": () => ({
      lines: [
        { text: "Total 12,400", frame: { x: 700, y: 440, width: 40, height: 20 }, confidence: 0.9 },
      ],
      bounds: { x: 0, y: 0, width: 1440, height: 900 },
      truncated: false,
    }),
    "computer.page": () => ({
      pid: 412,
      app: APPS[0],
      title: "Start Page",
      text: "Favourites",
      cut: false,
    }),
    "computer.screenshot": () => ({
      image: "iVBORw0KGgo=",
      mediaType: "image/png",
      width: 1280,
      height: 800,
      scale: 0.889,
      bounds: { x: 0, y: 0, width: 1440, height: 900 },
    }),
    "computer.ax.tree": () => ({
      pid: 412,
      app: APPS[0],
      nodes: [
        {
          path: [0],
          role: "AXWindow",
          title: "Start Page",
          enabled: true,
          focused: true,
          actions: [],
        },
        {
          path: [0, 0],
          role: "AXButton",
          title: "Send",
          frame: { x: 100, y: 200, width: 80, height: 24 },
          enabled: true,
          focused: false,
          actions: ["AXPress"],
        },
      ],
      truncated: false,
    }),
    "computer.ax.find": () => ({ pid: 412, elements: [] }),
    "computer.ax.perform": () => done("AXPress on element 0/0 of pid 412 in Safari"),
    "computer.ax.set": (p) => ({
      summary: "set the value of Amount in TextEdit",
      events: 1,
      app: APPS[1],
      element: {
        path: (p.element as { path: number[] }).path,
        role: "AXTextField",
        title: "Amount",
        value: p.value,
        frame: { x: 260, y: 200, width: 120, height: 22 },
        enabled: true,
        focused: false,
        actions: [],
      },
    }),
    "computer.input.click": (p) => done(`click left at (${p.x}, ${p.y}) in Safari`),
    "computer.input.type": () => done("type in Safari"),
    "computer.input.keys": () => done("press cmd+t in Safari"),
    "computer.input.scroll": () => done("scroll 3 lines down in Safari"),
    "computer.input.move": () => done("move the pointer in Safari"),
    "computer.input.drag": () => done("drag in Safari"),
    "computer.apps.quit": () => done("quit the app of pid 530"),
    "computer.apps.hide": () => done("hide the app of pid 530"),
    "computer.volumes.list": () => ({
      volumes: [{ name: "Installer", path: "/Volumes/Installer" }],
    }),
    "computer.volumes.eject": (p) => ({ ejected: { name: "Installer", path: p.path } }),
    "computer.trash.empty": () => ({ items: 4 }),
    "computer.plan": (p) => ({
      summary: "steps in TextEdit",
      steps: (p.steps as unknown[]).length,
    }),
    "computer.apps.activate": () => done("activate the app of pid 530"),
    "computer.apps.launch": () => done("launch com.apple.Notes"),
    "computer.files.open": (p) => done(`open ${p.file} in Numbers`),
    "computer.pages.open": (p) => done(`open ${p.url} in Safari`),
    "computer.stop": (p) => ({ stopped: p.resume !== true }),
    "computer.only": () => ({}),
    "computer.check": (p) => ({
      checks: p.timesOnly ? [] : [{ check: "displays", ok: true, ms: 1, count: 1 }],
      times: [],
      apps: [],
    }),
    "computer.verbs": () => ({
      app: { pid: 412, name: "Safari", bundleId: "com.apple.Safari", active: true },
      verbs: [{ verb: "go", tier: "now", about: "required", paths: ["keys"] }],
    }),
    "computer.do": (p) => ({ done: true, path: "keys", ...done(`${p.verb} in Safari`) }),
    "computer.windows": () => ({
      displays: [
        {
          id: 1,
          bounds: { x: 0, y: 0, width: 1440, height: 900 },
          work: { x: 0, y: 25, width: 1440, height: 800 },
          scale: 2,
          main: true,
          builtin: true,
        },
      ],
      windows: [
        {
          id: 7,
          pid: 0,
          app: "Window Server",
          bounds: { x: 0, y: 0, width: 1440, height: 25 },
          layer: 25,
          onScreen: true,
        },
        {
          id: 21,
          pid: 412,
          app: "Safari",
          bundleId: "com.apple.Safari",
          title: "Start Page",
          bounds: { x: 100, y: 100, width: 800, height: 600 },
          layer: 0,
          onScreen: true,
        },
        {
          id: 22,
          pid: 530,
          app: "TextEdit",
          bundleId: "com.apple.TextEdit",
          bounds: { x: 200, y: 150, width: 600, height: 500 },
          layer: 0,
          onScreen: false,
        },
      ],
    }),
    "computer.windows.act": (p) => ({
      summary: `${p.act} (window ${p.window})`,
      ...(p.act === "close"
        ? {}
        : {
            window: {
              id: p.window,
              pid: 412,
              app: "Safari",
              bounds: { x: 0, y: 25, width: 720, height: 800 },
              layer: 0,
              onScreen: true,
            },
          }),
    }),
  };
  const handlers: Handlers = {};
  for (const [method, answer] of Object.entries(all)) {
    (handlers as Record<string, unknown>)[method] = kept(method, answer);
  }
  return { ...handlers, ...over };
}

/** A view that keeps what it was asked to draw and say. */
export function recordingView() {
  const shown: Shown[] = [];
  const said: string[] = [];
  return {
    shown,
    said,
    last: () => shown.at(-1) as Shown,
    view: { show: (s: Shown) => shown.push(s), status: (text: string) => said.push(text) },
  };
}

/** A window and a document the page watches, as the desk's frame has them; the test moves them. */
export function seen(state: "visible" | "hidden" = "visible") {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: state });
  const turn = (to: "visible" | "hidden") => {
    document.visibilityState = to;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  return {
    presence: { window, document } satisfies Presence,
    focus: () => window.dispatchEvent(new Event("focus")),
    show: () => turn("visible"),
    hide: () => turn("hidden"),
  };
}

/** endue.computer mounted, with agent:eris allowed to run its commands. */
export async function mount(
  options: {
    handlers?: Handlers;
    /** The page's own field, which the check types into. */
    field?: Field;
    settings?: Record<string, unknown>;
    /** The desk's language. */
    language?: "en" | "ko" | "ja" | "zh" | "fr" | "de";
    /** The window and document the page watches to read the permissions again. */
    presence?: Presence;
  } = {},
) {
  const calls: Call[] = [];
  const recorded = recordingView();
  const host: TestHost = createTestHost({
    appId: "endue.computer",
    ...(options.language ? { language: options.language } : {}),
    messages: { folder: "messages", catalogs },
    handlers: computerHandlers(calls, options.handlers),
    settings: options.settings,
    callers: { "agent:eris": [{ permission: "cmd:invoke", ids: ["endue.computer.*"] }] },
  });
  let app: ReturnType<typeof createComputer> | undefined;
  defineUiApp(
    {
      async mount(ctx) {
        const view = { ...recorded.view, ...(options.field ? { field: options.field } : {}) };
        app = createComputer(ctx as never, view, options.presence);
        await app.ready;
      },
    },
    host.transport,
  );
  await host.settle();
  if (!app) throw new Error("endue.computer did not mount");
  const computer = (method: string) => calls.filter((c) => c.method === method);
  /** Invoke a tool as `caller`, the way Eris's tool call reaches the app. */
  const invokeAs = async (caller: string, id: string, args: Record<string, unknown> = {}) => {
    const scope = { permission: "cmd:invoke" as const, ids: [id] };
    const { invocationId } = await host.call("cmd.invoke", { id, args, scope }, caller);
    await host.settle();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await host.settle();
    return invocationId;
  };
  return { host, app, calls, computer, invokeAs, ...recorded };
}

export { StubError };
