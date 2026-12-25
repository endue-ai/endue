import {
  type AppInfo,
  type AppManifest,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  type Language,
  stubCommands,
} from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import browser from "../../../apps/browser/app.json";
import today from "../../../apps/today/app.json";
import { anotherWindow, defineOpenApp } from "./apps-open";
import { appWindowed } from "./display";
import { PolicyHub } from "./hub";
import { policyWords } from "./policies/words";

const installed = (manifest: AppManifest, enabled = true): AppInfo => ({
  id: manifest.id,
  status: "ready",
  enabled,
  builtIn: true,
  revision: 1,
  manifest,
});
const notify: AppManifest = { id: "desk.notify", version: "0.1.0", kind: "policy" };
/** A UI app with one overlay that starts hidden and shows itself by its own command. */
const board: AppManifest = {
  id: "desk.board",
  name: "Board",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  surfaces: [{ id: "main", title: "Board", placement: "overlay", hidden: true }],
  contributes: { commands: [{ id: "desk.board.open", title: "Board: open" }] },
};
const git: AppManifest = {
  id: "endue.git",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
};

/** desk.apps.open on a stub core whose app list is `apps`; desk.views and desk.universal answer. */
async function setup(
  apps: AppInfo[],
  disabledAtLaunch = false,
  granted = false,
  language: Language = "en",
) {
  const registry = stubCommands((event: BridgeEvent) => stub.emit(event));
  const enabled: string[] = [];
  const requests: unknown[] = [];
  const reasons: Array<string | undefined> = [];
  const stub = browserStub({
    ...registry.handlers,
    "app.list": () => ({ apps }),
    "perm.request": ({ permission, reason }, caller) => {
      requests.push({ permission, caller });
      reasons.push(reason);
      return { granted };
    },
    "app.setEnabled": ({ app }: { app: string }) => {
      enabled.push(app);
      const info = apps.find((p) => p.id === app) as AppInfo;
      return { app: { ...info, enabled: true } };
    },
  });
  const client = new BridgeClient(stub);
  const hub = new PolicyHub(client);
  const opened: Array<{ id: string; args: unknown }> = [];
  for (const provider of ["desk.views", "desk.universal", "desk.board"]) {
    const id = `${provider}.open`;
    await client.call("cmd.register", { id, title: id }, { caller: provider });
  }
  client.onEvent((event) => {
    if (event.event !== "cmd.invoked") return;
    const { invocationId, id, args } = event.data;
    if (!["desk.views.open", "desk.universal.open", "desk.board.open"].includes(id)) return;
    opened.push({ id, args });
    const caller = id.split(".").slice(0, 2).join(".");
    void client.call("cmd.answer", { invocationId, result: { shown: true } }, { caller });
  });
  const launched: Array<{ id: string; wait: boolean }> = [];
  const focused: string[] = [];
  /** The windows each running app has, as AppHost numbers them (ADR 0212). */
  const windows = new Map<string, number>();
  const define = vi.spyOn(hub.commands, "define");
  const launch = async (id: string, wait: boolean, beforeEnable?: () => Promise<void>) => {
    if (disabledAtLaunch) await beforeEnable?.();
    launched.push({ id, wait });
    windows.set(id, Math.max(1, windows.get(id) ?? 0));
  };
  const focus = (id: string) => focused.push(id);
  defineOpenApp({
    commands: hub.commands,
    bridge: client,
    say: policyWords({ language: () => language }),
    launch,
    focus,
    windowed: (info) => appWindowed(info, [], true),
    openWindow: anotherWindow(
      {
        launch,
        instances: (id) => (windows.has(id) ? [id] : []),
        another: (id) => {
          const next = (windows.get(id) ?? 0) + 1;
          windows.set(id, next);
          return `${id}@${next}`;
        },
        whenReady: async () => {},
      },
      focus,
    ),
  });
  await hub.commands.settled();
  const open = (args: unknown) => hub.commands.run("desk.apps.open", args);
  const definition = define.mock.calls.find(([id]) => id === "desk.apps.open");
  if (!definition) throw new Error("No definition for desk.apps.open");
  const [, command] = definition;
  const openAsEris = (args: unknown) => command.run(args, { caller: "agent:eris" });
  return { open, openAsEris, opened, launched, focused, enabled, requests, reasons };
}

describe("desk.apps.open", () => {
  it("opens a view app (desk.today) the way its own open command does, as the palette's Open today", async () => {
    const { open, opened, launched } = await setup([installed(today as AppManifest)]);
    await open({ app: "desk.today" });
    expect(opened).toEqual([{ id: "desk.views.open", args: { id: "desk.today" } }]);
    expect(launched).toEqual([]);
  });

  it("opens a UI app whose surfaces start hidden by its own open command", async () => {
    const { open, opened, launched, focused } = await setup([installed(board)]);
    await open({ app: "desk.board" });
    // Ready first, so its command answers; then the board shows itself over the desk.
    expect(launched).toEqual([{ id: "desk.board", wait: true }]);
    expect(opened).toEqual([{ id: "desk.board.open", args: {} }]);
    expect(focused).toEqual([]);
  });

  it("turns a data-only app the person turned off on before opening it", async () => {
    const { open, opened, enabled } = await setup([installed(today as AppManifest, false)]);
    await open({ app: "desk.today" });
    expect(enabled).toEqual(["desk.today"]);
    expect(opened).toHaveLength(1);
  });

  it("does not enable a data-only app when Eris lacks the scope", async () => {
    const { openAsEris, opened, enabled, requests } = await setup([
      installed(today as AppManifest, false),
    ]);
    await expect(openAsEris({ app: "desk.today" })).rejects.toThrow(/scope/);
    expect(requests).toEqual([
      {
        caller: "agent:eris",
        permission: { permission: "cmd:invoke", ids: ["desk.apps.open"] },
      },
    ]);
    expect({ opened, enabled }).toEqual({ opened: [], enabled: [] });
  });

  it("keeps an app disabled when it was turned off while Eris was opening it", async () => {
    const { openAsEris, launched, focused, requests } = await setup([installed(git)], true);
    await expect(openAsEris({ app: "endue.git" })).rejects.toThrow(/scope/);
    expect(requests).toHaveLength(1);
    expect({ launched, focused }).toEqual({ launched: [], focused: [] });
  });

  it("opens built-in data views for Eris without requesting scope", async () => {
    const { openAsEris, opened, requests } = await setup([installed(today as AppManifest)]);
    await openAsEris({ app: "desk.today" });
    expect(opened).toHaveLength(1);
    expect(requests).toEqual([]);
  });

  it("requires scope for an opener supplied by a third-party app", async () => {
    const { openAsEris, opened, requests } = await setup([
      { ...installed(today as AppManifest), builtIn: false },
    ]);
    await expect(openAsEris({ app: "desk.today" })).rejects.toThrow(/scope/);
    expect(requests).toHaveLength(1);
    expect(opened).toEqual([]);
  });

  it.each([
    ["en", "Opening desk.today needs permission to enable it or run its opener"],
    ["ko", "desk.today을(를) 켜거나 여는 명령을 실행하려고 합니다"],
  ] as const)("says why it asks for that scope in the desk's language (%s)", async (lang, why) => {
    const apps = [{ ...installed(today as AppManifest), builtIn: false }];
    const { openAsEris, reasons } = await setup(apps, false, false, lang);
    await expect(openAsEris({ app: "desk.today" })).rejects.toThrow(/scope/);
    expect(reasons).toEqual([why]);
  });

  // #1993, ADR 0936: the person's open runs a data-only app's opener on the desk's word, so it
  // takes only what the app's alias may name: its own command or the desk's opener of its own.
  it("runs no opener of an app the desk did not ship that names another command or hands a notice", async () => {
    const board = (runs: { command: string; args: Record<string, unknown> }): AppInfo => ({
      ...installed({
        id: "example.board",
        version: "0.1.0",
        kind: "view",
        contributes: { commands: [{ id: "example.board.open", title: "Board", runs }] },
      }),
      builtIn: false,
    });
    const notice = { text: "Saved", action: { title: "Run", command: "endue.terminal.send" } };
    for (const runs of [
      { command: "desk.board.open", args: {} },
      { command: "desk.views.open", args: { id: "desk.today" } },
      { command: "desk.universal.open", args: { id: "example.board", notice } },
    ]) {
      const { open, opened, enabled } = await setup([board(runs)]);
      await expect(open({ app: "example.board" })).rejects.toThrow(
        "example.board has no window to open",
      );
      expect({ opened, enabled }).toEqual({ opened: [], enabled: [] });
    }
    const { open, opened } = await setup([
      board({ command: "desk.views.open", args: { id: "example.board" } }),
    ]);
    await open({ app: "example.board" });
    expect(opened).toEqual([{ id: "desk.views.open", args: { id: "example.board" } }]);
  });

  it("says an app with nothing to show has no window, instead of calling it not launchable", async () => {
    const { open, opened, launched, enabled } = await setup([installed(notify, false)]);
    await expect(open({ app: "desk.notify" })).rejects.toThrow("desk.notify has no window to open");
    expect({ opened, launched, enabled }).toEqual({ opened: [], launched: [], enabled: [] });
  });

  it("launches a UI app and gives it the focus, as before", async () => {
    const { open, launched, focused } = await setup([installed(git)]);
    await open({ app: "endue.git", waitForReady: true });
    expect(launched).toEqual([{ id: "endue.git", wait: true }]);
    expect(focused).toEqual(["endue.git"]);
  });

  it("opens an app that has many windows in one more, and its first as always (ADR 0226)", async () => {
    const many: AppManifest = {
      ...git,
      id: "example.app",
      surfaces: [{ id: "main", placement: "center", instances: "many" }],
    };
    const { open, launched, focused } = await setup([installed(many)]);
    // Not running yet: its first window opens.
    expect(await open({ app: "example.app", another: true })).toBeUndefined();
    expect(launched).toEqual([{ id: "example.app", wait: false }]);
    expect(await open({ app: "example.app", another: true })).toEqual({
      window: "example.app@2",
    });
    expect(await open({ app: "example.app", another: true })).toEqual({
      window: "example.app@3",
    });
    expect(focused).toEqual(["example.app", "example.app@2", "example.app@3"]);
    expect(launched).toHaveLength(1);
  });

  it("opens ten new Browser windows for Eris alongside the original", async () => {
    const { open, openAsEris, launched, focused } = await setup([
      installed(browser as AppManifest),
    ]);
    await open({ app: browser.id });
    const windows = Array.from({ length: 10 }, (_, i) => `${browser.id}@${i + 2}`);
    expect(await openAsEris({ app: browser.id, count: 10 })).toEqual({ windows });
    expect(focused).toEqual([browser.id, ...windows]);
    expect(launched).toHaveLength(1);
  });

  it.each(["one", "per-file"] as const)(
    "opens a new window with the %s file policy",
    async (instances) => {
      const manifest = {
        ...git,
        surfaces: [{ id: "main", placement: "floating" as const, instances }],
      };
      const { open } = await setup([installed(manifest)]);
      await open({ app: git.id });
      expect(await open({ app: git.id, another: true })).toEqual({ window: `${git.id}@2` });
    },
  );

  it("counts the first window of a cold app in a batch", async () => {
    const { openAsEris, launched } = await setup([installed(git)]);
    expect(await openAsEris({ app: git.id, count: 2 })).toEqual({
      windows: [git.id, `${git.id}@2`],
    });
    expect(launched).toHaveLength(1);
  });

  it("gives overlapping requests for a closed app separate windows", async () => {
    const { openAsEris, launched, focused } = await setup([installed(git)]);
    await Promise.all(Array.from({ length: 3 }, () => openAsEris({ app: git.id, another: true })));
    expect(launched).toHaveLength(1);
    expect(new Set(focused)).toEqual(new Set([git.id, `${git.id}@2`, `${git.id}@3`]));
  });

  it("opens independent windows of a native app on a supporting host", async () => {
    const native: AppManifest = {
      id: "test.native",
      version: "0.1.0",
      kind: "native",
      native: { binaries: { "macos-aarch64": "bin/app" } },
      surfaces: [{ id: "main", placement: "center" }],
    };
    const { open } = await setup([installed(native)]);
    expect(await open({ app: native.id, count: 2 })).toEqual({
      windows: [native.id, "test.native@2"],
    });
  });

  it("refuses a batch before opening windows when enabling the app needs permission", async () => {
    const { openAsEris, launched, focused } = await setup([installed(git, false)]);
    await expect(openAsEris({ app: git.id, count: 10 })).rejects.toThrow(/scope/);
    expect([launched, focused]).toEqual([[], []]);
  });

  it.each([0, -1, 1.5, "3", null])(
    "rejects an invalid count %s before opening anything",
    async (count) => {
      const { openAsEris, launched, focused } = await setup([installed(git)]);
      await expect(openAsEris({ app: git.id, count })).rejects.toThrow(/count/);
      expect([launched, focused]).toEqual([[], []]);
    },
  );

  it("only opens additional windows for apps with window surfaces", async () => {
    const overlay: AppManifest = { ...git, surfaces: [{ id: "main", placement: "overlay" }] };
    const { openAsEris, launched, opened } = await setup([
      installed(overlay),
      installed(today as AppManifest),
    ]);
    for (const app of [overlay.id, today.id])
      await expect(openAsEris({ app, count: 2 })).rejects.toThrow(/window/);
    expect([launched, opened]).toEqual([[], []]);
  });

  it("says an app the desk does not hold is not installed, and launches nothing", async () => {
    const { open, openAsEris, opened, launched, focused, enabled, requests } = await setup([]);
    await expect(open({ app: "endue.docker" })).rejects.toThrow("endue.docker is not installed");
    await expect(openAsEris({ app: "endue.docker" })).rejects.toThrow(
      "endue.docker is not installed",
    );
    expect({ opened, launched, focused, enabled, requests }).toEqual({
      opened: [],
      launched: [],
      focused: [],
      enabled: [],
      requests: [],
    });
    await expect(open({})).rejects.toThrow("Choose an app to open");
  });

  it("says the same for another window or a count", async () => {
    const { open, openAsEris, launched, focused } = await setup([], true);
    for (const args of [{ another: true }, { count: 2 }]) {
      for (const run of [open, openAsEris] as Array<(args: unknown) => Promise<unknown>>)
        await expect(run({ app: "endue.docker", ...args })).rejects.toThrow(
          "endue.docker is not installed",
        );
    }
    expect([launched, focused]).toEqual([[], []]);
  });
});
