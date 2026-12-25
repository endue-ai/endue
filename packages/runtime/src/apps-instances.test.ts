import {
  type AppInfo,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  type StubHandlers,
} from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { AppHost } from "./apps";
import { anotherWindow } from "./apps-open";
import type { SurfaceSpec } from "./surfaces";

const IMAGES = "endue.images";

/** A ready, enabled per-file opener. */
function opener(id = IMAGES): AppInfo {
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
      surfaces: [{ id: "main", title: "Images", placement: "center", instances: "per-file" }],
    },
  } as AppInfo;
}

/** A host over fake frames, each recording what the runtime posted to it after its hello. */
async function mount(handlers: StubHandlers = {}) {
  const callers: Array<string | undefined> = [];
  const stub = browserStub({
    "app.list": () => ({ apps: [opener()] }),
    "fs.watch": (_params, caller) => {
      callers.push(caller);
      return { watchId: `w-${callers.length}` };
    },
    ...handlers,
  });
  const frames = new Map<string, { posted: unknown[]; window: Window; spec: SurfaceSpec }>();
  const closed: string[] = [];
  let receive = (_event: MessageEvent) => {};
  const win = {
    addEventListener: (_type: string, listener: typeof receive) => {
      receive = listener;
    },
    removeEventListener() {},
  } as unknown as Window;
  const host = new AppHost(
    {
      bridge: new BridgeClient(stub),
      win,
      open: (spec) => {
        const posted: unknown[] = [];
        const window = { postMessage: (m: unknown) => posted.push(m) } as unknown as Window;
        frames.set(spec.id, { posted, window, spec });
      },
      close: (id) => void closed.push(id),
      reload() {},
      frame: (id) => (closed.includes(id) ? null : (frames.get(id)?.window ?? null)),
    },
    { url: (id, path, _revision, surface) => `desk-app-surface://${surface}.${id}/${path}` },
  );
  await host.start();
  const say = (id: string, data: unknown) =>
    receive({ source: frames.get(id)?.window, data } as unknown as MessageEvent);
  const hello = (id: string) => {
    say(id, { type: "desk:hello" });
    const init = frames.get(id)?.posted[0];
    for (const frame of frames.values()) frame.posted.length = 0;
    return init;
  };
  hello(IMAGES);
  const posted = (id: string) => frames.get(id)?.posted ?? [];
  return { stub, host, say, hello, posted, frames, closed, callers };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("AppHost with an app's window hints (ADR 0226)", () => {
  it("opens each window of an app with what its manifest asks of its window", async () => {
    const window = { size: { width: 480, height: 360 }, opens: "out" } as const;
    const app = opener();
    const surface = { id: "main", placement: "center", instances: "many", window } as const;
    const manifest = { ...app.manifest, surfaces: [surface] } as AppInfo["manifest"];
    const { host, frames } = await mount({
      "app.list": () => ({ apps: [{ ...app, manifest }] }),
    });
    expect(frames.get(IMAGES)?.spec.window).toEqual(window);
    const second = anotherWindow(host, host.focused);
    await expect(second("endue.gone", false)).rejects.toThrow(/No launchable app/);
    const key = await second(IMAGES, false);
    expect(key).toBe(`${IMAGES}@2`);
    expect(frames.get(`${IMAGES}@2`)?.spec.window).toEqual(window);
  });
});

describe("AppHost with several windows of one app (ADR 0212)", () => {
  it("opens another window on a host of its own and tells its page which window it is", async () => {
    const { host, hello, frames } = await mount();
    const key = host.another(IMAGES);
    expect(key).toBe(`${IMAGES}@2`);
    expect(frames.get(key)?.spec).toMatchObject({
      id: key,
      surface: "main",
      placement: "center",
      src: `desk-app-surface://main--2.${IMAGES}/ui/index.html`,
    });
    expect(hello(key)).toEqual({
      type: "desk:init",
      appId: IMAGES,
      instance: key,
      state: undefined,
    });
    expect(host.mounted()).toEqual([IMAGES]);
    expect(host.instances(IMAGES)).toEqual([IMAGES, key]);
  });

  it("forwards every window's calls as the app, and its watch's changes to that window only", async () => {
    const { stub, host, say, hello, posted, callers } = await mount();
    const second = host.another(IMAGES);
    hello(second);
    const watch = (id: number) => ({ id, method: "fs.watch", params: { path: "~/b.png" } });
    say(second, { type: "desk:calls", calls: [watch(7)] });
    await tick();
    say(IMAGES, { type: "desk:calls", calls: [watch(8)] });
    await tick();
    expect(callers).toEqual([IMAGES, IMAGES]);
    posted(second).length = 0;
    posted(IMAGES).length = 0;

    const changed = (watchId: string) =>
      ({
        event: "fs.changed",
        data: { watchId, path: "~/b.png", change: "modified" },
      }) as BridgeEvent;
    stub.emit(changed("w-1"));
    expect(posted(second)).toEqual([{ type: "desk:event", event: changed("w-1") }]);
    expect(posted(IMAGES)).toEqual([]);
    stub.emit(changed("w-2"));
    expect(posted(IMAGES)).toEqual([{ type: "desk:event", event: changed("w-2") }]);
  });

  it("asks a window by its key, and an app id asks its first window", async () => {
    const { host, hello, posted } = await mount();
    const second = host.another(IMAGES);
    hello(second);
    void host.request(second, "desk.files.visit", { buffer: "file:~/b.png" });
    void host.request(IMAGES, "desk.files.visit", { buffer: "file:~/a.png" });
    expect(posted(second)).toMatchObject([
      { type: "desk:command", name: "desk.files.visit", args: { buffer: "file:~/b.png" } },
    ]);
    expect(posted(IMAGES)).toMatchObject([
      { type: "desk:command", name: "desk.files.visit", args: { buffer: "file:~/a.png" } },
    ]);
  });

  it("says a new window's key before it opens, for the tab that takes it (ADR 0270)", async () => {
    const { host, frames } = await mount();
    const heard: Array<[string, boolean]> = [];
    const key = host.another(IMAGES, (opening) => heard.push([opening, frames.has(opening)]));
    expect(heard).toEqual([[key, false]]);
    expect(frames.has(key)).toBe(true);
  });

  it("a later window that is not open unmounts nothing", async () => {
    const { host, closed } = await mount();
    const second = host.another(IMAGES);
    host.unmount(`${IMAGES}@9`);
    expect(closed).toEqual([]);
    expect(host.instances(IMAGES)).toEqual([IMAGES, second]);
  });

  it("closes one window and leaves the others; the last one takes the app with it", async () => {
    const { host, hello, closed } = await mount();
    const second = host.another(IMAGES);
    hello(second);
    const third = host.another(IMAGES);
    hello(third);
    host.unmount(second);
    expect(closed).toEqual([second]);
    expect(host.instances(IMAGES)).toEqual([IMAGES, third]);
    host.unmount(IMAGES);
    expect(host.mounted()).toEqual([IMAGES]);
    // Launching the app shows its window in use; asking it by its id asks that window.
    expect(host.inUse(IMAGES)).toBe(third);
    host.unmount(third);
    expect(closed).toEqual([second, IMAGES, third]);
    expect(host.mounted()).toEqual([]);
  });

  it("answers a command run in the window that ran it", async () => {
    let runs = 0;
    const { stub, host, say, hello, posted } = await mount({
      "cmd.invoke": () => ({ invocationId: `inv-${++runs}` }),
    });
    const second = host.another(IMAGES);
    hello(second);
    const run = { id: 3, method: "cmd.invoke", params: { id: "desk.files.open", args: {} } };
    say(second, { type: "desk:calls", calls: [run] });
    await tick();
    // The first window called the desk since: it is the app's window in use now.
    host.focused(IMAGES);
    posted(second).length = 0;
    const answered = {
      event: "cmd.answered",
      data: { invocationId: "inv-1", id: "desk.files.open", caller: IMAGES, ok: true, result: "b" },
    } as BridgeEvent;
    stub.emit(answered);
    expect(posted(second)).toEqual([{ type: "desk:event", event: answered }]);
    expect(posted(IMAGES)).toEqual([]);
  });

  it("publishes every window's search documents together, and takes a closed window's away", async () => {
    const published: Array<{ caller?: string; ids: string[] }> = [];
    const { host, say, hello } = await mount({
      "search.replace": (params, caller) => {
        const { documents } = params as { documents: Array<{ id: string }> };
        published.push({ caller, ids: documents.map((d) => d.id) });
        return {};
      },
    });
    const second = host.another(IMAGES);
    hello(second);
    const replace = (id: number, ...ids: string[]) => ({
      type: "desk:calls",
      calls: [
        {
          id,
          method: "search.replace",
          params: { documents: ids.map((path) => ({ id: path, title: path })) },
        },
      ],
    });
    say(IMAGES, replace(1, "~/a.md"));
    await tick();
    say(second, replace(2, "~/b.md", "~/c.md"));
    await tick();
    say(IMAGES, replace(3, "~/a.md", "~/d.md"));
    await tick();
    host.unmount(second);
    await tick();
    expect(published).toEqual([
      { caller: IMAGES, ids: ["~/a.md"] },
      { caller: IMAGES, ids: ["~/a.md", "~/b.md", "~/c.md"] },
      { caller: IMAGES, ids: ["~/b.md", "~/c.md", "~/a.md", "~/d.md"] },
      { caller: IMAGES, ids: ["~/a.md", "~/d.md"] },
    ]);
    // The app turning off leaves its last documents, as one window always did.
    host.unmount(IMAGES);
    await tick();
    expect(published).toHaveLength(4);
  });

  it("keeps each window's state and sleep apart", async () => {
    const { host, say, hello } = await mount();
    const second = host.another(IMAGES);
    hello(second);
    say(second, { type: "desk:state", state: { shown: "b.png" } });
    host.unloaded(second, { view: "b.png" });
    expect(host.asleep(second)).toBe(true);
    expect(host.asleep(IMAGES)).toBe(false);
    expect(hello(second)).toEqual({
      type: "desk:init",
      appId: IMAGES,
      instance: second,
      state: { shown: "b.png" },
      restored: { view: "b.png" },
    });
    expect(host.asleep(second)).toBe(false);
  });
});
