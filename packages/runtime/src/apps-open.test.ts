import {
  type AppInfo,
  type AppManifest,
  BridgeClient,
  type BridgeEvent,
  browserStub,
  stubCommands,
} from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import fleet from "../../../apps/fleet/app.json";
import today from "../../../apps/today/app.json";
import { defineOpenApp } from "./apps-open";
import { PolicyHub } from "./hub";

const installed = (manifest: AppManifest, enabled = true): AppInfo => ({
  id: manifest.id,
  status: "ready",
  enabled,
  builtIn: true,
  revision: 1,
  manifest,
});
const notify: AppManifest = { id: "desk.notify", version: "0.1.0", kind: "policy" };
const git: AppManifest = {
  id: "endue.git",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
};

/** desk.apps.open on a stub core whose app list is `apps`; desk.views and desk.universal answer. */
async function setup(apps: AppInfo[], disabledAtLaunch = false, granted = false) {
  const registry = stubCommands((event: BridgeEvent) => stub.emit(event));
  const enabled: string[] = [];
  const requests: unknown[] = [];
  const stub = browserStub({
    ...registry.handlers,
    "app.list": () => ({ apps }),
    "perm.request": ({ permission }, caller) => {
      requests.push({ permission, caller });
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
  for (const provider of ["desk.views", "desk.universal"]) {
    const id = `${provider}.open`;
    await client.call("cmd.register", { id, title: id }, { caller: provider });
  }
  client.onEvent((event) => {
    if (event.event !== "cmd.invoked") return;
    const { invocationId, id, args } = event.data;
    if (id !== "desk.views.open" && id !== "desk.universal.open") return;
    opened.push({ id, args });
    const caller = id.split(".").slice(0, 2).join(".");
    void client.call("cmd.answer", { invocationId, result: { shown: true } }, { caller });
  });
  const launched: Array<{ id: string; wait: boolean }> = [];
  const focused: string[] = [];
  /** The windows each running app has, as AppHost numbers them (ADR 0212). */
  const windows = new Map<string, number>();
  const define = vi.spyOn(hub.commands, "define");
  defineOpenApp({
    commands: hub.commands,
    bridge: client,
    launch: async (id: string, wait: boolean, beforeEnable?: () => Promise<void>) => {
      if (disabledAtLaunch) await beforeEnable?.();
      launched.push({ id, wait });
      windows.set(id, Math.max(1, windows.get(id) ?? 0));
    },
    focus: (id) => focused.push(id),
    another: async (id) => {
      const open = windows.get(id);
      if (open === undefined) return undefined;
      windows.set(id, open + 1);
      return `${id}@${open + 1}`;
    },
  });
  await hub.commands.settled();
  const open = (args: unknown) => hub.commands.run("desk.apps.open", args);
  const definition = define.mock.calls.find(([id]) => id === "desk.apps.open");
  if (!definition) throw new Error("No definition for desk.apps.open");
  const [, command] = definition;
  const openAsEris = (args: unknown) => command.run(args, { caller: "agent:eris" });
  return { open, openAsEris, opened, launched, focused, enabled, requests };
}

describe("desk.apps.open", () => {
  it("opens a view app (desk.today) the way its own open command does, as the palette's Open today", async () => {
    const { open, opened, launched } = await setup([installed(today as AppManifest)]);
    await open({ app: "desk.today" });
    expect(opened).toEqual([{ id: "desk.views.open", args: { id: "desk.today" } }]);
    expect(launched).toEqual([]);
  });

  it("opens a policy app with an open command (desk.fleet): its board", async () => {
    const { open, opened } = await setup([installed(fleet as AppManifest)]);
    await open({ app: "desk.fleet" });
    expect(opened).toEqual([
      { id: "desk.universal.open", args: { view: expect.objectContaining({ id: "desk.fleet" }) } },
    ]);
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

  it("refuses one more window of an app that has one, and says why", async () => {
    const { open, launched } = await setup([installed(git)]);
    await expect(open({ app: "endue.git", another: true })).rejects.toThrow(
      'endue.git opens in one window: its manifest\'s first surface does not say instances: "many"',
    );
    expect(launched).toEqual([]);
  });

  it("leaves an app it does not know to the launcher, which says so", async () => {
    const { open, launched } = await setup([]);
    await open({ app: "endue.gone" });
    expect(launched).toEqual([{ id: "endue.gone", wait: false }]);
    await expect(open({})).rejects.toThrow("Choose an app to open");
  });
});
