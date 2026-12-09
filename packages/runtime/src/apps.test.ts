import {
  type AppInfo,
  type AppManifest,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  type StubHandlers,
  stubCommands,
} from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { AppHostDeps } from "./app-host-deps";
import { AppHost } from "./apps";

/** A ready, enabled UI app with one centre surface and the permissions given. */
function app(
  id: string,
  permissions: Array<{ permission: string }> = [],
): AppInfo & { manifest: AppManifest } {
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
      permissions,
      surfaces: [{ id: "main", title: id, placement: "center" }],
    },
  } as AppInfo & { manifest: AppManifest };
}

/**
 * A host over fake frames that record what the runtime posted to them once they said hello, as
 * the SDK does when its page has loaded.
 */
async function mount(
  apps: AppInfo[],
  handlers: StubHandlers = {},
  mayMount?: (info: AppInfo) => boolean,
  more: Partial<AppHostDeps> = {},
) {
  const commands = stubCommands((event) => stub.emit(event));
  const stub = browserStub({
    ...commands.handlers,
    "app.list": () => ({ apps }),
    ...handlers,
  });
  const bridge = new BridgeClient(stub);
  const opened = new Map<string, boolean>();
  const frames = new Map<string, { posted: unknown[]; window: Window }>();
  let receive = (_event: MessageEvent) => {};
  const win = {
    addEventListener: (_type: string, listener: typeof receive) => {
      receive = listener;
    },
    removeEventListener() {},
  } as unknown as Window;
  const host = new AppHost(
    {
      bridge,
      win,
      mayMount,
      open: (spec) => {
        opened.set(spec.id, spec.hidden === true);
        const posted: unknown[] = [];
        const window = { postMessage: (m: unknown) => posted.push(m) } as unknown as Window;
        frames.set(spec.id, { posted, window });
      },
      close() {},
      reload() {},
      frame: (id) => frames.get(id)?.window ?? null,
      ...more,
    },
    { url: () => "about:blank" },
  );
  await host.start();
  /** A message from app `id`'s frame, as its SDK posts it. */
  const say = (id: string, data: unknown) =>
    receive({ source: frames.get(id)?.window, data } as unknown as MessageEvent);
  for (const [id, frame] of frames) {
    say(id, { type: "desk:hello" });
    frame.posted.length = 0;
  }
  return { stub, bridge, host, say, opened, posted: (id: string) => frames.get(id)?.posted ?? [] };
}

const prompt = {
  promptId: "p-1",
  caller: "endue.notes",
  permission: { permission: "fs:read", paths: ["~/Documents/**"] },
  reason: "To open qa.md",
  duration: "session",
};

describe("AppHost events", () => {
  it("posts an event the core addressed to an app to that app's frame and no other", async () => {
    const { stub, posted } = await mount([
      app("a.one", [{ permission: "perm:manage" }]),
      app("b.two"),
    ]);
    const event = { event: "perm.prompt", data: prompt, to: ["b.two"] } as unknown as BridgeEvent;
    stub.emit(event);
    expect(posted("b.two")).toEqual([{ type: "desk:event", event }]);
    expect(posted("a.one")).toEqual([]);
  });

  it("gives an unaddressed perm.prompt to the apps that manage permissions", async () => {
    const { stub, posted } = await mount([
      app("a.one", [{ permission: "perm:manage" }]),
      app("b.two"),
    ]);
    const event = { event: "perm.prompt", data: prompt } as unknown as BridgeEvent;
    stub.emit(event);
    expect(posted("a.one")).toEqual([{ type: "desk:event", event }]);
    expect(posted("b.two")).toEqual([]);
  });

  it("an app whose window closed and opened again still hears the process it started (#160)", async () => {
    const { stub, host, say, posted } = await mount([app("endue.terminal")], {
      "proc.spawn": () => ({ procId: "p-1" }),
    });
    const spawn = { id: 1, method: "proc.spawn", params: { command: "zsh" } };
    say("endue.terminal", { type: "desk:calls", calls: [spawn] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const output = (data: string) =>
      ({
        event: "proc.output",
        data: { procId: "p-1", stream: "pty", data, encoding: "utf8" },
      }) as BridgeEvent;

    // The window's ×: the app is put away for the session, and its shell goes on in the core.
    host.unmount("endue.terminal");
    stub.emit(output("while away"));
    await host.launch("endue.terminal");
    say("endue.terminal", { type: "desk:hello" });
    posted("endue.terminal").length = 0;
    stub.emit(output("echo two"));
    expect(posted("endue.terminal")).toEqual([{ type: "desk:event", event: output("echo two") }]);
  });
});

function dormant(id: string, autoStart = true): AppInfo {
  const base = app(id);
  return {
    ...base,
    enabled: false,
    ...(autoStart ? { autoStart } : {}),
    manifest: {
      ...base.manifest,
      autoload: true,
      contributes: {
        commands: [
          {
            id: `${id}.read`,
            title: "Read",
            description: "Read the document.",
            agent: true,
            readOnly: true,
          },
          { id: `${id}.edit`, title: "Edit" },
        ],
      },
    },
  };
}

describe("agent autoload", () => {
  it("registers eligible manifest tools and wakes a dormant reader in the background", async () => {
    const id = "endue.docs";
    const docs = dormant(id);
    const apps = [docs, dormant("example.manually-off", false), dormant("example.excluded")];
    const toggles: unknown[] = [];
    const { bridge, host, say, opened, posted } = await mount(
      apps,
      {
        "app.setEnabled": (params) => {
          toggles.push(params);
          apps[0] = { ...docs, enabled: true };
          return { app: apps[0] };
        },
      },
      (info) => info.id !== "example.excluded",
    );
    const scope = { permission: "cmd:invoke", ids: ["*"] } as const;
    expect(host.mounted()).toEqual([]);
    const list = await bridge.call("cmd.list", { scope: { ...scope, ids: ["*"] } });
    expect(list.commands.map((command) => command.id)).toEqual(["endue.docs.read"]);
    await bridge.call(
      "cmd.invoke",
      { id: "endue.docs.read", scope: { ...scope, ids: ["endue.docs.read"] } },
      { caller: "agent:eris" },
    );
    await vi.waitFor(() => expect(opened.get(id)).toBe(true));
    expect(toggles).toEqual([
      { app: id, enabled: true, automatic: true, scope: { permission: "app:manage" } },
    ]);
    say(id, { type: "desk:hello" });
    await vi.waitFor(() =>
      expect(posted(id)).toContainEqual(
        expect.objectContaining({
          type: "desk:event",
          event: {
            event: "cmd.invoked",
            data: expect.objectContaining({ id: "endue.docs.read", caller: "agent:eris" }),
          },
        }),
      ),
    );
  });
  it("leaves an app off when the person turns it off after discovery", async () => {
    const id = "endue.docs";
    const apps = [dormant(id)];
    const enabled = vi.fn();
    const { bridge, opened } = await mount(apps, {
      "app.setEnabled": () => {
        enabled();
        throw new Error("Disabled app should never be enabled");
      },
    });
    const answered = vi.fn();
    bridge.onEvent((event) => {
      if (event.event === "cmd.answered") answered(event.data);
    });
    apps[0] = dormant(id, false);
    const command = `${id}.read`;
    await bridge.call(
      "cmd.invoke",
      { id: command, scope: { permission: "cmd:invoke", ids: [command] } },
      { caller: "agent:eris" },
    );
    await vi.waitFor(() =>
      expect(answered).toHaveBeenCalledWith(
        expect.objectContaining({
          id: command,
          ok: false,
        }),
      ),
    );
    expect(enabled).not.toHaveBeenCalled();
    expect(opened.has(id)).toBe(false);
  });
});

describe("read-only commands (ADR 0412)", () => {
  const READER = "b.reader";

  /** Invoke one of a closed or sleeping provider's commands as `caller`, and answer it there. */
  async function invoked(provider: "closed" | "asleep", caller: string, command = "read") {
    const base = app(READER);
    const { autoload: _, ...manifest } = dormant(READER).manifest as AppManifest;
    const palette = app("my.palette");
    palette.manifest.provides = ["role:palette"];
    const shown: string[] = [];
    const { bridge, host, say, opened, posted } = await mount(
      [{ ...base, manifest }, app("a.caller"), palette],
      {},
      undefined,
      {
        show: (key, visible) => visible && shown.push(key),
        atStart: async () => ({
          asleep: new Set(provider === "asleep" ? [READER] : []),
          windows: new Map(),
        }),
      },
    );
    if (provider === "closed") {
      host.unmount(READER);
      opened.delete(READER);
    }
    expect(opened.has(READER)).toBe(false);
    const id = `${READER}.${command}`;
    const scope = { permission: "cmd:invoke" as const, ids: [id] };
    const { invocationId } = await bridge.call("cmd.invoke", { id, scope }, { caller });
    await vi.waitFor(() => expect(opened.has(READER)).toBe(true));
    say(READER, { type: "desk:hello" });
    const data = expect.objectContaining({ invocationId, id, caller });
    const event = { event: "cmd.invoked", data };
    await vi.waitFor(() =>
      expect(posted(READER)).toContainEqual(expect.objectContaining({ event })),
    );
    const answered = vi.fn();
    bridge.onEvent((one) => one.event === "cmd.answered" && answered(one.data));
    const answer = { invocationId, result: { rows: 3 } };
    say(READER, { type: "desk:calls", calls: [{ id: 1, method: "cmd.answer", params: answer }] });
    const done = expect.objectContaining({ ...answer, caller, ok: true });
    await vi.waitFor(() => expect(answered).toHaveBeenCalledWith(done));
    if (caller === "a.caller")
      expect(posted(caller)).toContainEqual({
        type: "desk:event",
        event: { event: "cmd.answered", data: done },
      });
    return { hidden: opened.get(READER), shown: shown.includes(READER) };
  }

  it("a read-only command an app invokes wakes its provider without showing its window", async () => {
    for (const provider of ["closed", "asleep"] as const) {
      const hidden = { hidden: true, shown: false };
      for (const caller of ["a.caller", "agent:eris"])
        expect(await invoked(provider, caller), `${provider} ${caller}`).toEqual(hidden);
      // The person's own calls, and a command that is not read-only, show the window as before.
      const open = { hidden: false, shown: provider === "closed" };
      for (const caller of ["desk", "my.palette"])
        expect(await invoked(provider, caller), `${provider} ${caller}`).toEqual(open);
      expect(await invoked(provider, "a.caller", "edit"), `${provider} edit`).toEqual(open);
    }
  });
});

describe("AppHost hot reload", () => {
  it("mounts an app that turns ready on an update, as a dev folder filled while the desk runs", async () => {
    // The folder was empty when the desk started: the core lists it as failed under its folder's id.
    const apps: AppInfo[] = [{ ...app("local.my-app"), status: "failed", manifest: undefined }];
    const { stub, host } = await mount(apps);
    expect(host.mounted()).toEqual([]);

    apps[0] = { ...app("local.my-app"), revision: 2 };
    const data = { app: "local.my-app", change: "updated", revision: 2 };
    stub.emit({ event: "app.changed", data } as BridgeEvent);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host.mounted()).toEqual(["local.my-app"]);
  });

  it("leaves an app that is still failed after an update unmounted", async () => {
    const apps: AppInfo[] = [{ ...app("local.my-app"), status: "failed", manifest: undefined }];
    const { stub, host } = await mount(apps);
    const data = { app: "local.my-app", change: "updated", revision: 2 };
    stub.emit({ event: "app.changed", data } as BridgeEvent);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host.mounted()).toEqual([]);
  });

  it("leaves an app put away for the session away when its files change", async () => {
    const { stub, host } = await mount([app("local.my-app")]);
    host.unmount("local.my-app");
    const data = { app: "local.my-app", change: "updated", revision: 2 };
    stub.emit({ event: "app.changed", data } as BridgeEvent);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(host.mounted()).toEqual([]);
  });
});

describe("AppHost surface URLs (#36)", () => {
  it("asks for each frame's URL with its surface, on mount and on every reload", async () => {
    const [one, bare] = [app("a.one"), app("b.two")];
    const board = [{ id: "board", title: "Board", placement: "center" as const }];
    const apps = [
      { ...one, manifest: { ...one.manifest, surfaces: board } },
      { ...bare, manifest: { ...bare.manifest, surfaces: [] } },
    ];
    const stub = browserStub({ "app.list": () => ({ apps: apps as AppInfo[] }) });
    const opened = new Map<string, string | undefined>();
    const reloaded: string[] = [];
    const host = new AppHost(
      {
        bridge: new BridgeClient(stub),
        win: { addEventListener() {}, removeEventListener() {} } as unknown as Window,
        open: (spec) => opened.set(spec.id, spec.src),
        close() {},
        reload: (_id, src) => reloaded.push(src),
        frame: () => null,
      },
      { url: (id, path, revision, surface) => `${surface}|${id}|${path}|${revision}` },
    );
    await host.start();
    expect(opened.get("a.one")).toBe("board|a.one|ui/index.html|1");
    // An app that declares no surface still gets one of its own.
    expect(opened.get("b.two")).toBe("main|b.two|ui/index.html|1");

    const data = { app: "a.one", change: "updated", revision: 2 };
    stub.emit({ event: "app.changed", data } as BridgeEvent);
    expect(reloaded).toEqual(["board|a.one|ui/index.html|2"]);
  });
});
