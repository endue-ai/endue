// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { browserCore } from "../bridge/core";
import { ManualClock } from "../clock";
import { createRuntime } from "../runtime";

async function desk() {
  const root = document.createElement("div");
  const core = browserCore({ manifests: [] });
  const runtime = createRuntime({ root, bridge: core.client, clock: new ManualClock() });
  await runtime.ready;
  return runtime;
}

it("answers declared settings with their defaults and winning layers", async () => {
  const hub = await desk();
  hub.settings.setLayer("init", { "desk.notify.dnd": true, "desk.theme.scheme": "light" });
  hub.settings.setLayer("profile", {
    "desk.theme.scheme": "system",
    "desk.theme.motion": "reduce",
  });
  hub.settings.setLayer("session", { "desk.theme.scheme": "light", "desk.theme.motion": 4 });
  await hub.commands.settled();

  expect(await hub.commands.run("desk.settings.get", { key: "desk.theme.scheme" })).toEqual({
    key: "desk.theme.scheme",
    value: "light",
    default: "dark",
    layer: "session",
  });
  expect(await hub.commands.run("desk.settings.get", { prefix: "desk.theme." })).toEqual([
    { key: "desk.theme.app-colors", value: true, default: true, layer: "default" },
    { key: "desk.theme.contrast", value: "system", default: "system", layer: "default" },
    { key: "desk.theme.motion", value: "reduce", default: "system", layer: "profile" },
    { key: "desk.theme.scheme", value: "light", default: "dark", layer: "session" },
  ]);
  expect(await hub.commands.run("desk.settings.get", { key: "desk.notify.dnd" })).toMatchObject({
    value: true,
    layer: "init",
  });
  await expect(hub.commands.run("desk.settings.get", { key: "unknown.value" })).rejects.toThrow(
    /declared/,
  );
  hub.dispose();
});

it("writes only declared, editable values that meet their whole schema", async () => {
  const hub = await desk();
  hub.settings.setDefaults({
    "desk.notify.info-ms": { kind: "integer", default: 1000, minimum: 0, maximum: 5000 },
    "example.theme.name": { kind: "string", default: "base", pattern: "^[a-z]+$" },
    "desk.theme.scheme": { kind: "string", default: "dark", choices: ["dark", "light"] },
    "desk.market.indexes": { kind: "array", default: [] },
    "desk.theme.markets": { kind: "array", default: [] },
    "desk.roles": { kind: "object", default: {} },
    "desk.keys.bindings": { kind: "array", default: [] },
    "endue.terminal.env": { kind: "object", default: {} },
  });
  hub.settings.setLayer("init", { "endue.terminal.env": { EXAMPLE: "env fixture" } });
  await hub.commands.settled();
  const set = (key: string, value: unknown) =>
    hub.commands.run("desk.settings.set", { key, value });

  for (const [key, value] of [
    ["desk.theme.scheme", "pink"],
    ["desk.notify.info-ms", 1.5],
    ["desk.notify.info-ms", -1],
    ["desk.notify.info-ms", 5001],
    ["example.theme.name", "Bad42"],
    ["desk.market.indexes", []],
    ["desk.theme.markets", []],
    ["desk.roles", {}],
    ["desk.keys.bindings", []],
    ["undeclared.key", 3],
  ] as const) {
    await expect(set(key, value)).rejects.toThrow();
    expect(Object.hasOwn(hub.settings.layer("session"), key)).toBe(false);
  }
  expect(await set("desk.notify.info-ms", 2500)).toEqual({
    key: "desk.notify.info-ms",
    value: 2500,
    default: 1000,
    layer: "session",
  });
  await hub.preferences.settled();
  const saved = await hub.preferences.bridge.call("store.get", { key: "preferences" });
  expect(saved.value).toMatchObject({ values: { "desk.notify.info-ms": 2500 } });
  await expect(
    hub.commands.run("desk.settings.get", { key: "endue.terminal.env" }),
  ).rejects.toThrow();
  expect(await hub.commands.run("desk.settings.get", { prefix: "endue.terminal." })).toEqual([]);
  hub.dispose();
});

it("an agent cannot change Traffic's lookup-names or keep", async () => {
  const hub = await desk();
  hub.settings.setDefaults({
    "endue.traffic.interval": { kind: "integer", default: 2, minimum: 1, maximum: 30 },
    "endue.traffic.keep": { kind: "integer", default: 24, minimum: 1, maximum: 168 },
    "endue.traffic.lookup-names": { kind: "boolean", default: false },
  });
  await hub.commands.settled();
  const set = (key: string, value: unknown) =>
    hub.commands.run("desk.settings.set", { key, value });

  for (const [key, value] of [
    ["endue.traffic.keep", 1],
    ["endue.traffic.lookup-names", true],
  ] as const) {
    const before = { ...hub.settings.layer("session") };
    await expect(set(key, value), key).rejects.toThrow(`Use Settings to change ${key}`);
    expect(hub.settings.layer("session")).toEqual(before);
  }
  // How often it looks is not one of them.
  expect(await set("endue.traffic.interval", 5)).toMatchObject({ value: 5, layer: "session" });
  hub.dispose();
});

// #1993, ADR 0936: a gesture runs its command on the desk's word, as a key does.
it("an agent cannot bind a gesture to a command, as it cannot bind a key", async () => {
  const hub = await desk();
  await hub.commands.settled();
  for (const [key, value] of [
    ["desk.hands.bindings", [{ gesture: "pinch", action: "endue.terminal.send" }]],
    ["desk.keys.bindings", [{ key: "Mod+K", command: "endue.terminal.send" }]],
  ] as const) {
    const before = { ...hub.settings.layer("session") };
    await expect(hub.commands.run("desk.settings.set", { key, value }), key).rejects.toThrow(
      `Use Settings to change ${key}`,
    );
    expect(hub.settings.layer("session")).toEqual(before);
  }
  hub.dispose();
});

it("an agent cannot turn the local agents' confinement off (ADR 0590)", async () => {
  const hub = await desk();
  hub.settings.setDefaults({
    "endue.local-agents.confined": { kind: "boolean", default: false },
  });
  await hub.commands.settled();
  const key = "endue.local-agents.confined";
  const before = { ...hub.settings.layer("session") };
  await expect(hub.commands.run("desk.settings.set", { key, value: false })).rejects.toThrow(
    `Use Settings to change ${key}`,
  );
  expect(hub.settings.layer("session")).toEqual(before);
  hub.dispose();
});

it("an agent cannot change Traffic's notices, rules, baseline or notice-addresses", async () => {
  const hub = await desk();
  hub.settings.setDefaults({
    "endue.traffic.notices": { kind: "boolean", default: false },
    "endue.traffic.rules": { kind: "object", default: {} },
    "endue.traffic.baseline": { kind: "integer", default: 14, minimum: 1, maximum: 90 },
    "endue.traffic.notice-addresses": { kind: "boolean", default: false },
  });
  await hub.commands.settled();
  const set = (key: string, value: unknown) =>
    hub.commands.run("desk.settings.set", { key, value });
  // A run cannot silence the notice about itself.
  for (const [key, value] of [
    ["endue.traffic.notices", false],
    ["endue.traffic.rules", { runReachingOut: { on: false } }],
    ["endue.traffic.baseline", 90],
    ["endue.traffic.notice-addresses", true],
  ] as const) {
    const before = { ...hub.settings.layer("session") };
    await expect(set(key, value), key).rejects.toThrow(`Use Settings to change ${key}`);
    expect(hub.settings.layer("session")).toEqual(before);
  }
  hub.dispose();
});

it("Eris cannot change how often she asks, and the person's choice reaches the core (ADR 0464)", async () => {
  const root = document.createElement("div");
  const core = browserCore({ manifests: [] });
  const hub = createRuntime({ root, bridge: core.client, clock: new ManualClock() });
  await hub.ready;
  const inCore = async () =>
    ((await core.client.call("settings.get", { key: "eris.approvals" })) as { value?: unknown })
      .value;
  expect(hub.settings.get("desk.eris.approvals")).toBe("important");
  await expect(
    hub.commands.run("desk.settings.set", { key: "desk.eris.approvals", value: "never" }),
  ).rejects.toThrow("Use Settings to change desk.eris.approvals");
  expect(hub.settings.get("desk.eris.approvals")).toBe("important");
  // The core reads no value as `important` too, so the default is not written.
  expect(await inCore()).toBeUndefined();
  hub.settings.set("desk.eris.approvals", "every");
  await vi.waitFor(async () => expect(await inCore()).toBe("every"));
  hub.dispose();
});

it("no agent writes the rules for its own commands or its limits in a folder (ADR 0892)", async () => {
  const root = document.createElement("div");
  const core = browserCore({ manifests: [] });
  const hub = createRuntime({ root, bridge: core.client, clock: new ManualClock() });
  await hub.ready;
  for (const [key, value] of [
    ["desk.eris.work-rules", "allow git push"],
    ["desk.eris.work-steps", 1000],
    ["desk.eris.work-minutes", 720],
    ["desk.eris.work-tokens", 1_000_000_000],
  ] as const) {
    const before = hub.settings.get(key);
    await expect(hub.commands.run("desk.settings.set", { key, value }), key).rejects.toThrow(
      `Use Settings to change ${key}`,
    );
    expect(hub.settings.get(key)).toEqual(before);
  }
  hub.dispose();
});
