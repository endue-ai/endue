// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AccountStatus, AppManifest } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { browserCore, memoryStore } from "../bridge/core";
import { PolicyHub } from "../hub";
import { invokeAsEris } from "./agent-tool-test";
import type { DeskContext } from "./context";
import { installCustomize } from "./customize";
import { CUSTOMIZE_KEY, LOCAL } from "./customize-store";

const policy = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../../../apps/customize/app.json"), "utf8"),
) as AppManifest;
const notes: AppManifest = {
  id: "endue.notes",
  name: "Notes",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
};
const palette: AppManifest = { ...notes, id: "desk.palette", name: "Palette" };
const signedIn = (email: string): AccountStatus => ({ state: "signed-in", profile: { email } });

type Shared = { message: { type: string; custom?: unknown }; app?: string; drop?: boolean };
const disposers: Array<() => void> = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

async function desk(stored: Record<string, unknown> = {}, safe = false) {
  const data: Record<string, unknown> = { ...stored };
  let status: AccountStatus = { state: "signed-out" };
  const core = browserCore({
    manifests: [policy, notes, palette],
    store: memoryStore(data),
    handlers: { "account.status": () => structuredClone(status) },
  });
  const bridge = core.client;
  const hub = new PolicyHub(bridge);
  hub.apply(core.apps);
  const shared: Shared[] = [];
  const share = (message: Shared["message"], app?: string, drop?: boolean) =>
    shared.push({ message, app, drop });
  const asked: string[] = [];
  const request = async (app: string, command: string) => {
    asked.push(`${app} ${command}`);
    return "body\n  main#app";
  };
  const mounted = (app: string) => app === "endue.notes";
  const context = { hub, bridge, share, mounted, request } as unknown as DeskContext;
  const customize = installCustomize(context, safe);
  disposers.push(
    () => customize.dispose(),
    () => hub.commands.dispose(),
  );
  await customize.loaded;
  await hub.commands.settled();
  const account = async (next: AccountStatus) => {
    status = next;
    core.stub.emit({ event: "account.changed", data: next });
    // Each swap sends the new set: wait for it rather than for a fixed time, which load outlasts.
    const before = shared.length;
    await expect.poll(() => shared.length).toBeGreaterThan(before);
  };
  const last = (app: string) => shared.filter((s) => s.app === app).at(-1);
  return { data, hub, bridge, shared, last, account, asked };
}

const record = (sets: Record<string, Record<string, unknown>>) => ({
  [CUSTOMIZE_KEY]: { version: 1, sets },
});

describe("desk.customize (ADR 0398)", () => {
  it("sends this computer's kept changes to each app's windows at start", async () => {
    const { last } = await desk(
      record({ [LOCAL]: { "endue.notes": { css: "body { margin: 0 }", updated: "x" } } }),
    );
    expect(last("endue.notes")).toEqual({
      message: { type: "desk:custom", custom: { css: "body { margin: 0 }", js: undefined } },
      app: "endue.notes",
      drop: false,
    });
  });

  it("lets Eris change an app's style, keeps it, and undoes it to the style before", async () => {
    const { bridge, data, last } = await desk();
    const result = await invokeAsEris(bridge, "desk.customize.style", {
      app: "endue.notes",
      css: "textarea { font-size: 18px }",
      note: "bigger text",
    });
    expect(result).toEqual({ app: "endue.notes" });
    expect(last("endue.notes")?.message.custom).toEqual({
      css: "textarea { font-size: 18px }",
      js: undefined,
    });
    expect(data[CUSTOMIZE_KEY]).toMatchObject({
      sets: {
        [LOCAL]: { "endue.notes": { css: "textarea { font-size: 18px }", note: "bigger text" } },
      },
    });
    await invokeAsEris(bridge, "desk.customize.restore-style", { args: {}, result });
    expect(last("endue.notes")).toMatchObject({ message: { custom: {} }, drop: true });
    expect(await invokeAsEris(bridge, "desk.customize.list")).toMatchObject({ apps: [] });
  });

  it("marks scripts irreversible, refuses one for the palette and an app that is not there", async () => {
    const { bridge, hub, asked } = await desk();
    const { commands } = await bridge.call("cmd.list", {
      scope: { permission: "cmd:invoke", ids: ["desk.customize.*"] },
    });
    const byId = new Map(commands.map((c) => [c.id, c]));
    expect(byId.get("desk.customize.script")).toMatchObject({ irreversible: true });
    expect(byId.get("desk.customize.style")?.irreversible).not.toBe(true);
    expect(byId.get("desk.customize.list")).toMatchObject({ readOnly: true });
    await expect(
      hub.commands.run("desk.customize.script", { app: "desk.palette", js: "1" }),
    ).rejects.toThrow(/no script/);
    await expect(
      invokeAsEris(bridge, "desk.customize.style", { app: "endue.nothing", css: "a{}" }),
    ).rejects.toThrow(/not an installed app/);
    await hub.commands.run("desk.customize.script", { app: "endue.notes", js: "go()" });
    expect(await invokeAsEris(bridge, "desk.customize.get", { app: "endue.notes" })).toMatchObject({
      app: "endue.notes",
      js: "go()",
      page: "ui/index.html",
      outline: "body\n  main#app",
    });
    expect(asked).toEqual(["endue.notes desk.customize.outline"]);
  });

  it("keeps a set per endue account and swaps it at sign-in and sign-out", async () => {
    const { bridge, data, last, account } = await desk();
    await invokeAsEris(bridge, "desk.customize.style", { app: "endue.notes", css: "a {}" });
    // The first sign-in takes this computer's set.
    await account(signedIn("Person@Example.com"));
    expect(last("endue.notes")?.message.custom).toEqual({ css: "a {}", js: undefined });
    await invokeAsEris(bridge, "desk.customize.style", { app: "endue.notes", css: "b {}" });
    const sets = (data[CUSTOMIZE_KEY] as { sets: Record<string, unknown> }).sets;
    const owners = Object.keys(sets);
    expect(owners).toHaveLength(2);
    expect(owners.join()).not.toContain("example");
    // Another account starts from this computer's set, not the first account's.
    await account(signedIn("other@example.com"));
    expect(last("endue.notes")?.message.custom).toEqual({ css: "a {}", js: undefined });
    await invokeAsEris(bridge, "desk.customize.clear", { app: "endue.notes" });
    expect(last("endue.notes")).toMatchObject({ drop: true });
    await account(signedIn("person@example.com"));
    expect(last("endue.notes")?.message.custom).toEqual({ css: "b {}", js: undefined });
    await account({ state: "signed-out" });
    expect(last("endue.notes")?.message.custom).toEqual({ css: "a {}", js: undefined });
  });

  it("sends nothing in safe mode or while desk.customize.enabled is off, and resumes after", async () => {
    const kept = record({ [LOCAL]: { "endue.notes": { css: "a {}", updated: "x" } } });
    expect((await desk(kept, true)).shared).toEqual([]);
    const { hub, last, shared } = await desk(kept);
    hub.settings.set("desk.customize.enabled", false);
    expect(last("endue.notes")).toMatchObject({ message: { custom: {} }, drop: true });
    hub.settings.set("desk.customize.enabled", true);
    expect(last("endue.notes")?.message.custom).toEqual({ css: "a {}", js: undefined });
    expect(shared).toHaveLength(3);
  });
});
